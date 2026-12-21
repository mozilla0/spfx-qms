<#
.SYNOPSIS
  Richtet die Berechtigungen für den QMS-Freigabe-Workflow ein (Vier-Augen-Prinzip, geschützte Nachweise).

.DESCRIPTION
  - Legt die Gruppe «QMS Genehmigende» an (Name anpassbar) und füllt sie optional mit den Rolleninhabern
    aus der Liste «QMS Rollen».
  - Legt drei Berechtigungsstufen an:
      «QMS Genehmigen»                   Lesen, Hinzufügen, Bearbeiten, Elemente genehmigen – ohne Löschen
      «QMS Hinzufügen und Bearbeiten»    Lesen, Hinzufügen, Bearbeiten – ohne Löschen
      «QMS Nur hinzufügen»               Lesen und Hinzufügen – ohne Bearbeiten und Löschen
  - «QMS Prozessdokumente»: nur «QMS Genehmigende» erhalten zusätzlich das Recht «Elemente genehmigen».
  - «QMS Freigaben» (Freigabeprotokoll): Mitglieder und Genehmigende dürfen hinzufügen und bearbeiten
    (der Workflow trägt Entscheide nach), aber nicht löschen.
  - «QMS Lesebestätigungen»: Mitglieder und Besucher dürfen nur hinzufügen.
  Vor jeder Änderung wird der Ist-Zustand als CSV exportiert (Kontrolle und Rollback).

  Mit -BackendMode (empfohlen ab v3, wenn das QMS-Backend/Azure Function eingerichtet ist):
  - «QMS Freigaben» und «QMS Lesebestätigungen»: Mitglieder, Besucher und Genehmigende nur Lesen –
    geschrieben wird ausschliesslich vom Backend (App-Berechtigung Sites.Selected).
  - «QMS Prozessdokumente»: niemand ausser Besitzern hat «Elemente genehmigen»; die Genehmigenden
    erhalten «QMS Hinzufügen und Bearbeiten». Die Inhaltsgenehmigung setzt nur das Backend.

  Besitzer behalten Vollzugriff und können technisch immer genehmigen und löschen – Besitzer daher klein halten.

  Benötigte Rechte: Websitesammlungsadministrator/-besitzer der QMS-Site.
  App-only: SharePoint «Sites.FullControl.All» oder «Sites.Selected» mit FullControl auf der QMS-Site.

.PARAMETER SyncRoleOwners
  Fügt alle Rolleninhaber aus «QMS Rollen» der Gruppe «QMS Genehmigende» hinzu.

.PARAMETER PruneApprovers
  Entfernt aus «QMS Genehmigende» alle, die keine Rolleninhaber sind (nur zusammen mit -SyncRoleOwners).

.PARAMETER BackendMode
  Berechtigungen für den Betrieb mit QMS-Backend: Protokolle für Benutzer nur lesbar, Genehmigen nur durch das Backend.

.EXAMPLE
  ./Set-QmsPermissions.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> -Interactive -SyncRoleOwners -WhatIf

.EXAMPLE
  ./Set-QmsPermissions.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> -Interactive -BackendMode -WhatIf

.EXAMPLE
  ./Set-QmsPermissions.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> `
    -Tenant <tenant>.onmicrosoft.com -Thumbprint <thumbprint> -SyncRoleOwners -PruneApprovers
#>
#Requires -Version 7
#Requires -Modules PnP.PowerShell
[CmdletBinding(SupportsShouldProcess, DefaultParameterSetName = 'Interactive')]
param(
    [Parameter(Mandatory)] [string] $SiteUrl,
    [Parameter(Mandatory)] [string] $ClientId,
    [Parameter(ParameterSetName = 'Interactive')] [switch] $Interactive,
    [Parameter(ParameterSetName = 'Certificate', Mandatory)] [string] $Tenant,
    [Parameter(ParameterSetName = 'Certificate')] [string] $Thumbprint,
    [Parameter(ParameterSetName = 'Certificate')] [string] $CertificatePath,
    [Parameter(ParameterSetName = 'Certificate')] [securestring] $CertificatePassword,
    [string] $ApproverGroupName = 'QMS Genehmigende',
    [switch] $SyncRoleOwners,
    [switch] $PruneApprovers,
    [switch] $BackendMode,
    [string] $ExportFolder = (Join-Path ([System.IO.Path]::GetTempPath()) 'qms-permissions'),
    [string] $LogPath = (Join-Path ([System.IO.Path]::GetTempPath()) "qms-permissions-$(Get-Date -Format 'yyyyMMdd-HHmmss').log")
)

$ErrorActionPreference = 'Stop'
$summary = [ordered]@{ Geprueft = 0; Geaendert = 0; Fehler = 0 }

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

# Berechtigungsstufen (Rechte nach SharePoint PermissionKind)
$baseRights = @('ViewListItems', 'OpenItems', 'ViewVersions', 'ViewFormPages', 'Open', 'ViewPages', 'BrowseUserInfo', 'UseRemoteAPIs', 'UseClientIntegration')
$roleDefinitions = [ordered]@{
    'QMS Genehmigen'                = @{ Rights = $baseRights + @('AddListItems', 'EditListItems', 'ApproveItems'); Description = 'QMS: Lesen, Hinzufügen, Bearbeiten und Elemente genehmigen – ohne Löschen' }
    'QMS Hinzufügen und Bearbeiten' = @{ Rights = $baseRights + @('AddListItems', 'EditListItems');                Description = 'QMS: Lesen, Hinzufügen und Bearbeiten – ohne Löschen (Freigabeprotokoll)' }
    'QMS Nur hinzufügen'            = @{ Rights = $baseRights + @('AddListItems');                                 Description = 'QMS: Lesen und Hinzufügen – ohne Bearbeiten und Löschen (Lesebestätigungen)' }
}

$lists = @{
    Documents = 'QmsProzessdokumente'
    Approvals = 'Lists/QmsFreigaben'
    Acks      = 'Lists/QmsLesebestaetigungen'
    Roles     = 'Lists/QmsRollen'
}

function Get-ListAssignments($List) {
    Get-PnPProperty -ClientObject $List -Property HasUniqueRoleAssignments, RoleAssignments | Out-Null
    foreach ($ra in $List.RoleAssignments) {
        Get-PnPProperty -ClientObject $ra -Property Member, RoleDefinitionBindings | Out-Null
        [pscustomobject]@{
            Liste      = $List.Title
            Prinzipal  = $ra.Member.Title
            LoginName  = $ra.Member.LoginName
            Typ        = $ra.Member.PrincipalType
            Stufen     = ($ra.RoleDefinitionBindings | ForEach-Object Name) -join '; '
            Eindeutig  = $List.HasUniqueRoleAssignments
        }
    }
}

function Set-GroupRolesOnList($List, [string] $GroupName, [string[]] $Roles) {
    # Setzt genau diese Stufen für die Gruppe auf der Liste (andere Stufen der Gruppe werden entfernt).
    $current = @(Get-ListAssignments $List | Where-Object Prinzipal -eq $GroupName | ForEach-Object { $_.Stufen -split '; ' } | Where-Object { $_ })
    $summary.Geprueft++
    $toRemove = @($current | Where-Object { $Roles -notcontains $_ })
    $toAdd = @($Roles | Where-Object { $current -notcontains $_ })
    if (-not $toRemove -and -not $toAdd) {
        Write-Log "«$($List.Title)»: $GroupName hat bereits $($Roles -join ', ')"
        return
    }
    if ($PSCmdlet.ShouldProcess("$($List.Title) / $GroupName", "Stufen setzen: $($Roles -join ', ') (entfernen: $($toRemove -join ', '))")) {
        foreach ($r in $toAdd) { Invoke-WithRetry { Set-PnPListPermission -Identity $List -Group $GroupName -AddRole $r } }
        foreach ($r in $toRemove) { Invoke-WithRetry { Set-PnPListPermission -Identity $List -Group $GroupName -RemoveRole $r } }
        $summary.Geaendert++
        Write-Log "«$($List.Title)»: $GroupName → $($Roles -join ', ')"
    }
}

function Confirm-UniquePermissions($List) {
    Get-PnPProperty -ClientObject $List -Property HasUniqueRoleAssignments | Out-Null
    if (-not $List.HasUniqueRoleAssignments -and $PSCmdlet.ShouldProcess($List.Title, 'Vererbung unterbrechen (Berechtigungen kopieren)')) {
        Invoke-WithRetry { Set-PnPList -Identity $List -BreakRoleInheritance -CopyRoleAssignments | Out-Null }
        $summary.Geaendert++
        Write-Log "«$($List.Title)»: Berechtigungsvererbung unterbrochen (bestehende Rechte übernommen)"
    }
}

try {
    New-Item -ItemType Directory -Path $ExportFolder -Force | Out-Null
    if ($PSCmdlet.ParameterSetName -eq 'Certificate') {
        if ($Thumbprint) {
            Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -Thumbprint $Thumbprint
        } elseif ($CertificatePath) {
            Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -CertificatePath $CertificatePath -CertificatePassword $CertificatePassword
        } else {
            throw 'Bitte -Thumbprint oder -CertificatePath angeben.'
        }
    } else {
        Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Interactive
    }
    Write-Log "Verbunden mit $SiteUrl"

    $owners = Get-PnPGroup -AssociatedOwnerGroup
    $members = Get-PnPGroup -AssociatedMemberGroup
    $visitors = Get-PnPGroup -AssociatedVisitorGroup
    $docList = Get-PnPList -Identity $lists.Documents -ThrowExceptionIfListNotFound
    $approvalList = Get-PnPList -Identity $lists.Approvals -ThrowExceptionIfListNotFound
    $ackList = Get-PnPList -Identity $lists.Acks -ThrowExceptionIfListNotFound

    # 1) Ist-Zustand exportieren
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $export = Join-Path $ExportFolder "qms-berechtigungen-vorher-$stamp.csv"
    @($docList, $approvalList, $ackList | ForEach-Object { Get-ListAssignments $_ }) | Export-Csv -Path $export -Encoding utf8
    Write-Log "Ist-Zustand exportiert: $export"

    # 2) Berechtigungsstufen
    $existingRoles = @(Get-PnPRoleDefinition | ForEach-Object Name)
    foreach ($name in $roleDefinitions.Keys) {
        $summary.Geprueft++
        if ($existingRoles -contains $name) {
            Write-Log "Berechtigungsstufe «$name» vorhanden"
            continue
        }
        if ($PSCmdlet.ShouldProcess($name, 'Berechtigungsstufe anlegen')) {
            $def = $roleDefinitions[$name]
            Invoke-WithRetry { Add-PnPRoleDefinition -RoleName $name -Include $def.Rights -Description $def.Description | Out-Null }
            $summary.Geaendert++
            Write-Log "Berechtigungsstufe «$name» angelegt"
        }
    }

    # 3) Gruppe «QMS Genehmigende»
    $summary.Geprueft++
    $approverGroup = Get-PnPGroup -Identity $ApproverGroupName -ErrorAction SilentlyContinue
    if (-not $approverGroup -and $PSCmdlet.ShouldProcess($ApproverGroupName, 'SharePoint-Gruppe anlegen')) {
        $approverGroup = Invoke-WithRetry { New-PnPGroup -Title $ApproverGroupName -Owner $owners.Title -Description 'QMS: Rolleninhaber, die Prozesse und Dokumente freigeben' }
        $summary.Geaendert++
        Write-Log "Gruppe «$ApproverGroupName» angelegt"
        # Lesezugriff auf die Site, damit Genehmigende ohne Mitgliedschaft die QMS-Seiten sehen
        $reader = Get-PnPRoleDefinition | Where-Object { $_.RoleTypeKind -eq 'Reader' } | Select-Object -First 1
        if ($reader) { Invoke-WithRetry { Set-PnPWebPermission -Group $ApproverGroupName -AddRole $reader.Name } }
    }

    # 4) Rolleninhaber → Gruppe
    if ($SyncRoleOwners) {
        $roleOwners = @{}
        foreach ($item in Get-PnPListItem -List $lists.Roles -PageSize 500) {
            foreach ($u in @($item['QmsRoleOwners'])) {
                if (-not $u -or -not $u.LookupId) { continue }
                # Anmeldenamen über die Site-Benutzer-ID auflösen (zuverlässiger als die E-Mail-Adresse)
                $user = Invoke-WithRetry { Get-PnPUser -Identity $u.LookupId -ErrorAction SilentlyContinue }
                if ($user -and $user.Email) { $roleOwners[$user.Email.ToLowerInvariant()] = $user }
            }
        }
        $current = @(Get-PnPGroupMember -Group $ApproverGroupName -ErrorAction SilentlyContinue | Where-Object PrincipalType -eq 'User')
        $currentMails = @($current | ForEach-Object { ($_.Email ?? '').ToLowerInvariant() })
        foreach ($mail in $roleOwners.Keys) {
            $summary.Geprueft++
            if ($currentMails -contains $mail) { continue }
            if ($PSCmdlet.ShouldProcess($ApproverGroupName, "Mitglied hinzufügen: $mail")) {
                try {
                    Invoke-WithRetry { Add-PnPGroupMember -Group $ApproverGroupName -LoginName $roleOwners[$mail].LoginName }
                    $summary.Geaendert++
                    Write-Log "Rolleninhaber hinzugefügt: $mail"
                } catch {
                    $summary.Fehler++
                    Write-Log "Hinzufügen fehlgeschlagen ($mail): $($_.Exception.Message)" 'ERROR'
                }
            }
        }
        if ($PruneApprovers) {
            foreach ($m in $current) {
                $mail = ($m.Email ?? '').ToLowerInvariant()
                if ($mail -and -not $roleOwners.ContainsKey($mail) -and $PSCmdlet.ShouldProcess($ApproverGroupName, "Mitglied entfernen: $mail")) {
                    Invoke-WithRetry { Remove-PnPGroupMember -Group $ApproverGroupName -LoginName $m.LoginName }
                    $summary.Geaendert++
                    Write-Log "Kein Rolleninhaber mehr, entfernt: $mail"
                }
            }
        }
        Write-Log "Rolleninhaber gefunden: $($roleOwners.Count)"
    }

    $readerRole = (Get-PnPRoleDefinition | Where-Object { $_.RoleTypeKind -eq 'Reader' } | Select-Object -First 1).Name
    if ($BackendMode) { Write-Log 'Backend-Modus: Protokolle nur lesbar, Genehmigen nur durch das Backend' }

    # 5) Prozessdokumente: «Elemente genehmigen» nur für die Genehmigenden (Backend-Modus: für niemanden ausser Besitzern)
    Confirm-UniquePermissions $docList
    if ($BackendMode) {
        Set-GroupRolesOnList $docList $ApproverGroupName @('QMS Hinzufügen und Bearbeiten')
    } else {
        Set-GroupRolesOnList $docList $ApproverGroupName @('QMS Genehmigen')
    }
    # Warnung: andere Prinzipale mit Genehmigungsrecht (ausser Besitzern)
    try {
        $approveRoles = @(Get-PnPRoleDefinition | Where-Object {
                Get-PnPProperty -ClientObject $_ -Property BasePermissions | Out-Null
                $_.BasePermissions.Has([Microsoft.SharePoint.Client.PermissionKind]::ApproveItems)
            } | ForEach-Object Name)
        $allowedApprovers = if ($BackendMode) { @($owners.Title) } else { @($owners.Title, $ApproverGroupName) }
        Get-ListAssignments $docList | Where-Object { $_.Prinzipal -notin $allowedApprovers } | ForEach-Object {
            $hit = @($_.Stufen -split '; ' | Where-Object { $approveRoles -contains $_ })
            if ($hit) { Write-Log "Achtung: «$($_.Prinzipal)» kann Dokumente genehmigen ($($hit -join ', ')) – Vier-Augen-Prinzip prüfen" 'WARN' }
        }
    } catch {
        Write-Log "Prüfung der Genehmigungsrechte übersprungen: $($_.Exception.Message)" 'WARN'
    }

    # 6) Freigabeprotokoll: hinzufügen und bearbeiten, nicht löschen (Backend-Modus: nur lesen)
    Confirm-UniquePermissions $approvalList
    $approvalRole = if ($BackendMode) { $readerRole } else { 'QMS Hinzufügen und Bearbeiten' }
    Set-GroupRolesOnList $approvalList $members.Title @($approvalRole)
    Set-GroupRolesOnList $approvalList $ApproverGroupName @($approvalRole)
    if ($visitors -and $BackendMode) { Set-GroupRolesOnList $approvalList $visitors.Title @($readerRole) }

    # 7) Lesebestätigungen: nur hinzufügen, auch Besucher (Backend-Modus: nur lesen)
    Confirm-UniquePermissions $ackList
    $ackRole = if ($BackendMode) { $readerRole } else { 'QMS Nur hinzufügen' }
    Set-GroupRolesOnList $ackList $members.Title @($ackRole)
    if ($visitors) { Set-GroupRolesOnList $ackList $visitors.Title @($ackRole) }

    if (-not $WhatIfPreference) {
        $after = Join-Path $ExportFolder "qms-berechtigungen-nachher-$stamp.csv"
        @($docList, $approvalList, $ackList | ForEach-Object { Get-ListAssignments $_ }) | Export-Csv -Path $after -Encoding utf8
        Write-Log "Neuer Zustand exportiert: $after"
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
