<#
.SYNOPSIS
  Tägliche Wiedervorlage des QMS: Erinnert Verantwortliche per Mail an überfällige und bald fällige
  Überprüfungen, Termine und offene Freigaben.

.DESCRIPTION
  Liest die QMS-Listen der Site (Prozesse, Prozessdokumente, Risiken, Massnahmen, Audits, Lieferanten,
  rechtliche Anforderungen, Schulungen, Freigaben) und sendet pro Person eine Zusammenfassung.
  Gedacht für den unbeaufsichtigten Betrieb (Azure Automation, Cron, Aufgabenplanung) mit einer
  App-Registrierung und Zertifikat.

  Benötigte Berechtigungen der App-Registrierung (Application):
    - SharePoint: Sites.Selected (Lesen auf der QMS-Site) oder Sites.Read.All
    - Microsoft Graph: Mail.Send (mit Exchange-Zugriffsrichtlinie auf das Absenderpostfach beschränken)

.EXAMPLE
  ./Send-QmsReminders.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> `
    -Tenant <tenant>.onmicrosoft.com -CertificatePath ./qms.pfx -SenderMailbox qms@<domain> -WhatIf

.EXAMPLE
  ./Send-QmsReminders.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> `
    -Tenant <tenant>.onmicrosoft.com -Thumbprint <thumbprint> -SenderMailbox qms@<domain> -HorizonDays 14
#>
#Requires -Version 7
#Requires -Modules PnP.PowerShell
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)] [string] $SiteUrl,
    [Parameter(Mandatory)] [string] $ClientId,
    [Parameter(Mandatory)] [string] $Tenant,
    [Parameter(Mandatory)] [string] $SenderMailbox,
    [string] $CertificatePath,
    [securestring] $CertificatePassword,
    [string] $Thumbprint,
    [ValidateRange(1, 180)] [int] $HorizonDays = 30,
    [string] $LogPath = (Join-Path ([System.IO.Path]::GetTempPath()) "qms-reminders-$(Get-Date -Format 'yyyyMMdd').log")
)

$ErrorActionPreference = 'Stop'

function Write-Log([string] $Message, [string] $Level = 'INFO') {
    $line = '{0} [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message
    Write-Host $line
    Add-Content -Path $LogPath -Value $line
}

function Invoke-WithRetry([scriptblock] $Action, [int] $MaxAttempts = 5) {
    for ($i = 1; $i -le $MaxAttempts; $i++) {
        try { return & $Action }
        catch {
            if ($i -lt $MaxAttempts -and $_.Exception.Message -match '429|503|throttl') {
                $wait = [math]::Pow(2, $i) * 5
                Write-Log "Throttling – neuer Versuch in $wait s ($i/$MaxAttempts)" 'WARN'
                Start-Sleep -Seconds $wait
            } else { throw }
        }
    }
}

function Get-Items([string] $ListUrl) {
    try {
        return @(Invoke-WithRetry { Get-PnPListItem -List $ListUrl -PageSize 500 })
    } catch {
        Write-Log "Liste $ListUrl nicht lesbar: $($_.Exception.Message)" 'WARN'
        return @()
    }
}

function ConvertTo-Html([string] $Text) { [System.Net.WebUtility]::HtmlEncode($Text) }

# Register: Listen-URL, Fälligkeitsfeld, Verantwortlich, Statusfeld, offene Status
$registers = @(
    @{ Label = 'Risiko';               Url = 'Lists/QmsRisiken';                Due = 'QmsNextReview'; Owner = 'QmsOwner'; Status = 'QmsRegisterStatus'; Open = @('Offen', 'In Behandlung') }
    @{ Label = 'Massnahme';            Url = 'Lists/QmsMassnahmen';             Due = 'QmsDueDate';    Owner = 'QmsOwner'; Status = 'QmsRegisterStatus'; Open = @('Offen', 'In Arbeit', 'Umgesetzt') }
    @{ Label = 'Audit';                Url = 'Lists/QmsAudits';                 Due = 'QmsAuditDate';  Owner = 'QmsOwner'; Status = 'QmsRegisterStatus'; Open = @('Geplant', 'Durchgeführt', 'Bericht erstellt') }
    @{ Label = 'Lieferant';            Url = 'Lists/QmsLieferanten';            Due = 'QmsNextReview'; Owner = 'QmsOwner'; Status = $null; Open = @() }
    @{ Label = 'Rechtliche Anforderung'; Url = 'Lists/QmsRechtlicheAnforderungen'; Due = 'QmsNextReview'; Owner = 'QmsOwner'; Status = 'QmsRegisterStatus'; Open = @('Offen', 'Teilweise erfüllt') }
    @{ Label = 'Schulung';             Url = 'Lists/QmsSchulungen';             Due = 'QmsNextReview'; Owner = 'QmsOwner'; Status = $null; Open = @() }
)

$summary = [ordered]@{ Empfaenger = 0; Punkte = 0; OhneVerantwortung = 0; Gesendet = 0; Fehler = 0 }
try {
    if ($Thumbprint) {
        Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -Thumbprint $Thumbprint
    } elseif ($CertificatePath) {
        Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -CertificatePath $CertificatePath -CertificatePassword $CertificatePassword
    } else {
        throw 'Bitte -Thumbprint oder -CertificatePath angeben.'
    }
    Write-Log "Verbunden mit $SiteUrl (Vorlauf $HorizonDays Tage)"

    $today = (Get-Date).Date
    $horizon = $today.AddDays($HorizonDays)
    $web = Get-PnPWeb -Includes ServerRelativeUrl
    $base = $SiteUrl.TrimEnd('/')
    $perPerson = @{}

    function Add-Entry($people, [string] $Label, [string] $Title, [datetime] $Due, [string] $Link) {
        $valid = @($people | Where-Object { $_ -and $_.Email })
        if ($valid.Count -eq 0) { $summary.OhneVerantwortung++; return }
        foreach ($p in $valid) {
            $key = $p.Email.ToLowerInvariant()
            if (-not $perPerson.ContainsKey($key)) { $perPerson[$key] = @{ Name = $p.LookupValue; Email = $p.Email; Items = [System.Collections.Generic.List[object]]::new(); Approvals = [System.Collections.Generic.List[string]]::new() } }
            $perPerson[$key].Items.Add([pscustomobject]@{ Label = $Label; Title = $Title; Due = $Due; Link = $Link; Overdue = ($Due -lt $today) })
        }
    }

    # Rollen → Inhaber
    $roleOwners = @{}
    foreach ($r in Get-Items 'Lists/QmsRollen') { $roleOwners[[int]$r.Id] = @($r['QmsRoleOwners']) }

    # Prozesse
    foreach ($p in Get-Items 'Lists/QmsProzesse') {
        $due = $p['QmsNextReview']
        if (-not $due -or $p['QmsStatus'] -in @('archived', 'Archiviert')) { continue }
        $due = ([datetime]$due).ToLocalTime().Date
        if ($due -gt $horizon) { continue }
        $owners = if ($p['QmsProcessOwner']) { @($p['QmsProcessOwner']) } elseif ($p['QmsRole']) { $roleOwners[[int]$p['QmsRole'].LookupId] } else { @() }
        Add-Entry $owners 'Prozess' $p['Title'] $due "$base/SitePages/Prozess.aspx?pid=$($p.Id)"
    }

    # Dokumente
    foreach ($d in Get-Items 'QmsProzessdokumente') {
        if ($d.FileSystemObjectType -ne 'File' -or -not $d['QmsNextReview']) { continue }
        $due = ([datetime]$d['QmsNextReview']).ToLocalTime().Date
        if ($due -gt $horizon) { continue }
        $owners = if ($d['QmsDocOwner']) { @($d['QmsDocOwner']) } elseif ($d['QmsDocRole']) { $roleOwners[[int]$d['QmsDocRole'].LookupId] } else { @() }
        Add-Entry $owners 'Dokument' $d['FileLeafRef'] $due ("{0}{1}" -f ([uri]$base).GetLeftPart('Authority'), $d['FileRef'])
    }

    # Register
    foreach ($reg in $registers) {
        foreach ($i in Get-Items $reg.Url) {
            if (-not $i[$reg.Due]) { continue }
            if ($reg.Status -and $reg.Open.Count -gt 0 -and ($reg.Open -notcontains $i[$reg.Status])) { continue }
            $due = ([datetime]$i[$reg.Due]).ToLocalTime().Date
            if ($due -gt $horizon) { continue }
            Add-Entry @($i[$reg.Owner]) $reg.Label $i['Title'] $due "$base/$($reg.Url)/DispForm.aspx?ID=$($i.Id)"
        }
    }

    # Offene Freigaben → Genehmigende
    foreach ($a in Get-Items 'Lists/QmsFreigaben') {
        if ($a['QmsApprovalStatus'] -notin @('pending', 'Ausstehend')) { continue }  # ab v3 Codes, davor deutsche Texte
        foreach ($p in @($a['QmsApprovalApprovers'] | Where-Object { $_ -and $_.Email })) {
            $key = $p.Email.ToLowerInvariant()
            if (-not $perPerson.ContainsKey($key)) { $perPerson[$key] = @{ Name = $p.LookupValue; Email = $p.Email; Items = [System.Collections.Generic.List[object]]::new(); Approvals = [System.Collections.Generic.List[string]]::new() } }
            $perPerson[$key].Approvals.Add([string]$a['Title'])
        }
    }

    $summary.Empfaenger = $perPerson.Count
    foreach ($entry in $perPerson.Values) {
        $items = $entry.Items | Sort-Object Due
        $summary.Punkte += $items.Count + $entry.Approvals.Count
        $overdue = @($items | Where-Object Overdue).Count
        $rows = ($items | ForEach-Object {
            $color = if ($_.Overdue) { '#b42318' } else { '#9a5b00' }
            "<tr><td style='padding:4px 8px;color:$color;white-space:nowrap'>$($_.Due.ToString('dd.MM.yyyy'))</td><td style='padding:4px 8px'><a href='$($_.Link)'>$(ConvertTo-Html $_.Title)</a></td><td style='padding:4px 8px;color:#6b7280'>$($_.Label)</td></tr>"
        }) -join ''
        $approvals = if ($entry.Approvals.Count) { "<p><strong>Offene Freigaben:</strong> $((($entry.Approvals | ForEach-Object { ConvertTo-Html $_ }) -join ', '))</p>" } else { '' }
        $body = "<div style='font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2937'><p>Hallo $(ConvertTo-Html $entry.Name)</p><p>Im QMS sind folgende Punkte fällig:</p><table style='border-collapse:collapse;font-size:13px'>$rows</table>$approvals<p><a href='$base/SitePages/Cockpit.aspx'>Meine Aufgaben öffnen</a></p><p style='color:#6b7280;font-size:12px'>Automatische Erinnerung des QMS.</p></div>"
        $subject = "QMS: $overdue überfällig, $(@($items).Count - $overdue + $entry.Approvals.Count) offen"

        if ($PSCmdlet.ShouldProcess($entry.Email, "Erinnerung senden ($subject)")) {
            try {
                Invoke-WithRetry { Send-PnPMail -From $SenderMailbox -To $entry.Email -Subject $subject -Body $body -BodyContentType Html } | Out-Null
                $summary.Gesendet++
                Write-Log "Gesendet an $($entry.Email): $subject"
            } catch {
                $summary.Fehler++
                Write-Log "Fehler bei $($entry.Email): $($_.Exception.Message)" 'ERROR'
            }
        }
    }
}
catch {
    $summary.Fehler++
    Write-Log $_.Exception.Message 'ERROR'
    throw
}
finally {
    Write-Log ('Zusammenfassung: ' + (($summary.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ', '))
}
