<#
.SYNOPSIS
  Erstellt ein Teams-App-Paket (ZIP), das die QMS-Seiten als persönliche App in Microsoft Teams anzeigt.

.DESCRIPTION
  Das Paket enthält ein Teams-Manifest (v1.17) mit je einem Tab pro QMS-Seite (Prozesslandkarte, Cockpit,
  Register, Berichte). Die Seiten werden über die SharePoint-Anmeldung für Teams (teamslogon.aspx) geladen,
  es ist keine eigene App-Registrierung nötig.
  Das ZIP wird anschliessend im Teams Admin Center unter «Teams-Apps → Apps verwalten → Hochladen»
  bereitgestellt (oder mit -Publish direkt über Microsoft Graph in den Organisationskatalog geladen).

  Einzelne Webparts lassen sich zusätzlich als Kanal-Registerkarte nutzen: In SharePoint im App-Katalog
  die App auswählen und «Mit Teams synchronisieren» – die QMS-Webparts unterstützen Teams-Registerkarten.

.PARAMETER SiteUrl
  Absolute URL der QMS-Site, z. B. https://contoso.sharepoint.com/sites/qms

.PARAMETER Pages
  Seiten als Hashtable «Tabname = Seitendatei». Standard: die von «Seiten erstellen» angelegten Seiten.

.PARAMETER Publish
  Paket über Microsoft Graph in den Organisationskatalog laden bzw. aktualisieren.
  Benötigt das Modul Microsoft.Graph.Authentication und die delegierte Berechtigung AppCatalog.ReadWrite.All
  (Teams-Administrator). Bei neuen Versionen -Version erhöhen.

.EXAMPLE
  ./New-QmsTeamsApp.ps1 -SiteUrl https://contoso.sharepoint.com/sites/qms -WhatIf

.EXAMPLE
  ./New-QmsTeamsApp.ps1 -SiteUrl https://contoso.sharepoint.com/sites/qms -AppName 'QMS' -OutputPath ./qms-teams.zip
#>
#Requires -Version 7
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)] [ValidatePattern('^https://[^/]+\.sharepoint\.com/')] [string] $SiteUrl,
    [string] $AppName = 'QMS',
    [string] $AppFullName = 'QMS – Qualität und Informationssicherheit',
    [System.Collections.Specialized.OrderedDictionary] $Pages = ([ordered]@{
        'Prozesslandkarte' = 'Prozesslandkarte.aspx'
        'Cockpit'          = 'Cockpit.aspx'
        'Register'         = 'Register.aspx'
        'Berichte'         = 'Berichte.aspx'
    }),
    [string] $AppId,
    [string] $Version = '1.0.0',
    [string] $AccentColor = '#3D5F82',
    [string] $IconFolder = (Join-Path $PSScriptRoot '..' 'teams'),
    [string] $OutputPath = (Join-Path (Get-Location) 'qms-teams-app.zip'),
    [switch] $Publish,
    [string] $LogPath = (Join-Path (Get-Location) "qms-teams-app-$(Get-Date -Format 'yyyyMMdd-HHmmss').log")
)

$ErrorActionPreference = 'Stop'

function Write-Log([string] $Message, [string] $Level = 'INFO') {
    $line = '{0} [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message
    Write-Host $line
    Add-Content -Path $LogPath -Value $line
}

$uri = [Uri] $SiteUrl.TrimEnd('/')
$hostName = $uri.Host
$sitePath = $uri.AbsolutePath.TrimEnd('/')
# Stabile App-ID je Site, damit ein neues Paket die bestehende App aktualisiert
if (-not $AppId) {
    $md5 = [System.Security.Cryptography.MD5]::Create()
    $hash = $md5.ComputeHash([Text.Encoding]::UTF8.GetBytes("qms-teams:$($uri.AbsoluteUri.ToLowerInvariant())"))
    $AppId = ([Guid]::new($hash)).ToString()
}

$tabs = @()
foreach ($name in $Pages.Keys) {
    $pagePath = "$sitePath/SitePages/$($Pages[$name])"
    $tabs += [ordered]@{
        entityId   = 'qms-' + ($Pages[$name] -replace '\.aspx$', '').ToLowerInvariant()
        name       = $name
        contentUrl = "https://$hostName/_layouts/15/teamslogon.aspx?spfx=true&dest=$([Uri]::EscapeDataString($pagePath))"
        websiteUrl = "https://$hostName$pagePath"
        scopes     = @('personal')
    }
}

$manifest = [ordered]@{
    '$schema'          = 'https://developer.microsoft.com/en-us/json-schemas/teams/v1.17/MicrosoftTeams.schema.json'
    manifestVersion    = '1.17'
    version            = $Version
    id                 = $AppId
    developer          = [ordered]@{ name = $AppName; websiteUrl = $uri.AbsoluteUri; privacyUrl = $uri.AbsoluteUri; termsOfUseUrl = $uri.AbsoluteUri }
    name               = [ordered]@{ short = $AppName; full = $AppFullName }
    description        = [ordered]@{
        short = 'Prozesse, Dokumente, Register und Berichte des Managementsystems.'
        full  = 'Prozesslandkarte, Cockpit, ISMS-Register und Berichte (Normabdeckung, Management-Review, Audit, RACI) des QMS direkt in Teams.'
    }
    icons              = [ordered]@{ color = 'color.png'; outline = 'outline.png' }
    accentColor        = $AccentColor
    staticTabs         = $tabs
    permissions        = @('identity')
    validDomains       = @($hostName, '*.login.microsoftonline.com', '*.sharepoint.com', '*.sharepointonline.com', 'spoppe-b.azureedge.net',
                           'spoprod-a.akamaihd.net', 'publiccdn.sharepointonline.com', 'res.cdn.office.net')
    webApplicationInfo = [ordered]@{ id = '00000003-0000-0ff1-ce00-000000000000'; resource = "https://$hostName" }
}

$work = Join-Path ([IO.Path]::GetTempPath()) "qms-teams-$([Guid]::NewGuid().ToString('N'))"
try {
    New-Item -ItemType Directory -Path $work | Out-Null
    foreach ($icon in 'color.png', 'outline.png') {
        $source = Join-Path $IconFolder $icon
        if (-not (Test-Path $source)) { throw "Icon fehlt: $source" }
        Copy-Item $source (Join-Path $work $icon)
    }
    $manifest | ConvertTo-Json -Depth 6 | Set-Content -Path (Join-Path $work 'manifest.json') -Encoding utf8NoBOM

    if ($PSCmdlet.ShouldProcess($OutputPath, 'Teams-App-Paket erstellen')) {
        if (Test-Path $OutputPath) { Remove-Item $OutputPath }
        Compress-Archive -Path (Join-Path $work '*') -DestinationPath $OutputPath
        Write-Log "Paket erstellt: $OutputPath (App-ID $AppId, $($tabs.Count) Tabs)"
    }

    if ($Publish -and $PSCmdlet.ShouldProcess('Teams-Organisationskatalog', 'App hochladen bzw. aktualisieren')) {
        Import-Module Microsoft.Graph.Authentication -ErrorAction Stop
        if (-not (Get-MgContext)) { Connect-MgGraph -Scopes 'AppCatalog.ReadWrite.All' -NoWelcome }
        $bytes = [IO.File]::ReadAllBytes($OutputPath)
        $found = Invoke-MgGraphRequest -Method GET -Uri "https://graph.microsoft.com/v1.0/appCatalogs/teamsApps?`$filter=externalId eq '$AppId'"
        if ($found.value.Count -gt 0) {
            $catalogId = $found.value[0].id
            Invoke-MgGraphRequest -Method POST -Uri "https://graph.microsoft.com/v1.0/appCatalogs/teamsApps/$catalogId/appDefinitions" `
                -Body $bytes -ContentType 'application/zip' | Out-Null
            Write-Log "Neue App-Version im Organisationskatalog hochgeladen ($catalogId)."
        } else {
            Invoke-MgGraphRequest -Method POST -Uri 'https://graph.microsoft.com/v1.0/appCatalogs/teamsApps' `
                -Body $bytes -ContentType 'application/zip' | Out-Null
            Write-Log 'App in den Organisationskatalog geladen.'
        }
    }
} catch {
    Write-Log $_.Exception.Message 'ERROR'
    throw
} finally {
    if (Test-Path $work) { Remove-Item $work -Recurse -Force }
}

Write-Log 'Zusammenfassung: Paket bereit. Im Teams Admin Center hochladen und für die gewünschten Personen freigeben.'
