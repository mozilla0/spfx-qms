<#
.SYNOPSIS
  Richtet das QMS-Backend (Azure Function) ein bzw. aktualisiert es – idempotent, mit -WhatIf.

.DESCRIPTION
  Führt die Schritte aus dem README («Backend (Azure Function)») der Reihe nach aus. Bereits Vorhandenes wird
  erkannt und übersprungen, das Script kann also beliebig oft laufen (z. B. für ein Code-Update nur mit -OnlyCode).

    1. API-App-Registrierung «QMS Backend» mit Application ID URI api://<app-id> und Scope «user_impersonation»
    2. Ressourcengruppe, Storage Account, Function App (Node 24, Flex Consumption) mit Managed Identity
    3. App-Rolle SharePoint «Sites.Selected» für die Managed Identity
    4. Zugriff der Managed Identity nur auf die QMS-Site(s): Write, danach FullControl (Inhaltsgenehmigung, Rechteprüfung)
    5. Exchange Online «RBAC for Applications»: Mail.Send nur für das Absenderpostfach
       (bewusst KEINE Mail.Send-Berechtigung in Entra – die gälte für alle Postfächer)
    6. App-Einstellungen und CORS
    7. Backend veröffentlichen:
       - mit fertigem Paket qms-backend.zip (liegt neben dem Script oder -PackagePath): per «az functionapp deployment
         source config-zip» – dafür braucht es kein Repo, kein Node und keine Functions Core Tools
       - sonst aus dem Repo (Ordner ../backend): lokal bauen, testen und mit «func publish --no-build» veröffentlichen

  Voraussetzungen auf dem ausführenden Rechner:
    - PowerShell 7, Azure CLI («az login» als Global Admin bzw. Application Admin + Contributor auf der Subscription)
    - PnP.PowerShell (Verbindung mit einer eigenen App-Registrierung, die Sites.FullControl.All hat: -PnPClientId)
    - ExchangeOnlineManagement (für Schritt 5, Exchange-Admin)
    - nur ohne qms-backend.zip: Node 22 und Azure Functions Core Tools v4 (npm i -g azure-functions-core-tools@4)

.PARAMETER TenantName
  Kurzname des Tenants, z. B. «contoso» für contoso.sharepoint.com.

.PARAMETER SiteUrl
  Eine oder mehrere QMS-Sites (absolute URLs).

.PARAMETER FunctionAppName
  Weltweit eindeutiger Name der Function App, z. B. «qms-backend-contoso».

.PARAMETER SenderMailbox
  Absenderpostfach (freigegebenes Postfach muss bestehen). Leer = keine Mails.

.PARAMETER OnlyCode
  Nur Schritt 7 (neuen Code veröffentlichen), z. B. nach einem Update des Repos.

.EXAMPLE
  ./Deploy-QmsBackend.ps1 -TenantName contoso -SiteUrl https://contoso.sharepoint.com/sites/qms `
    -FunctionAppName qms-backend-contoso -SenderMailbox qms@contoso.ch -PnPClientId <pnp-app-id> -WhatIf

.EXAMPLE
  ./Deploy-QmsBackend.ps1 -TenantName contoso -SiteUrl https://contoso.sharepoint.com/sites/qms `
    -FunctionAppName qms-backend-contoso -OnlyCode
#>
#Requires -Version 7
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)] [string] $TenantName,
    [Parameter(Mandatory)] [string[]] $SiteUrl,
    [Parameter(Mandatory)] [string] $FunctionAppName,
    [string] $SenderMailbox,
    [string] $PnPClientId,
    [string] $ResourceGroup = 'rg-qms-backend',
    [string] $Location = 'switzerlandnorth',
    [string] $StorageAccount,
    # Application Insights (CAF: appi-…); leer = Azure benennt es wie die Function App
    [string] $AppInsightsName,
    [string] $ApiAppName = 'QMS Backend',
    [ValidateSet('de', 'en', 'fr', 'it')] [string] $Language = 'de',
    [string] $ReminderSchedule = '0 0 5 * * 1-5',
    [int] $ReminderHorizonDays = 30,
    [ValidateSet('Write', 'FullControl')] [string] $SitePermission = 'FullControl',
    [switch] $SkipExchange,
    [switch] $SkipCode,
    [switch] $OnlyCode,
    [string] $PackagePath = (Join-Path $PSScriptRoot 'qms-backend.zip'),
    [string] $BackendPath = (Join-Path $PSScriptRoot '..' 'backend'),
    [string] $LogPath = (Join-Path ([System.IO.Path]::GetTempPath()) "deploy-qms-backend-$(Get-Date -Format 'yyyyMMdd-HHmmss').log")
)

$ErrorActionPreference = 'Stop'
$SiteUrl = @($SiteUrl | ForEach-Object { $_.Trim().TrimEnd('/') })
if (-not $StorageAccount) {
    # 3–24 Zeichen, nur Kleinbuchstaben und Ziffern
    $StorageAccount = ('st' + ($FunctionAppName -replace '[^a-z0-9]', '')).ToLowerInvariant()
    if ($StorageAccount.Length -gt 24) { $StorageAccount = $StorageAccount.Substring(0, 24) }
}
$sharePointResourceAppId = '00000003-0000-0ff1-ce00-000000000000'
$summary = [ordered]@{}

function Write-Log([string] $Message, [string] $Level = 'INFO') {
    $line = '{0} [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message
    Write-Host $line -ForegroundColor $(switch ($Level) { 'ERROR' { 'Red' } 'WARN' { 'Yellow' } 'OK' { 'Green' } default { 'Gray' } })
    Add-Content -Path $LogPath -Value $line
}

# Azure CLI aufrufen; Ausgabe als Objekt (JSON) oder $null. Fehler brechen ab, ausser -AllowFail.
function Invoke-Az([string[]] $Arguments, [switch] $AllowFail) {
    $out = & az @Arguments --only-show-errors -o json 2>&1
    if ($LASTEXITCODE -ne 0) {
        if ($AllowFail) { return $null }
        throw "az $($Arguments -join ' ') fehlgeschlagen: $out"
    }
    $text = ($out | Out-String).Trim()
    if (-not $text) { return $null }
    return $text | ConvertFrom-Json -Depth 20
}

# Graph-Aufruf über az rest; der Body geht über eine Datei (keine Quoting-Probleme unter Windows).
function Invoke-Graph([string] $Method, [string] $Uri, $Body) {
    $azArgs = @('rest', '--method', $Method, '--uri', $Uri)
    $file = $null
    if ($null -ne $Body) {
        $file = New-TemporaryFile
        $Body | ConvertTo-Json -Depth 20 | Set-Content -Path $file -Encoding utf8
        $azArgs += @('--headers', 'Content-Type=application/json', '--body', "@$file")
    }
    try { return Invoke-Az $azArgs } finally { if ($file) { Remove-Item $file -ErrorAction SilentlyContinue } }
}

function Assert-Tool([string] $Name, [string] $Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) { throw "$Name fehlt. $Hint" }
}

try {
    Write-Log "Protokoll: $LogPath"
    Assert-Tool 'az' 'Azure CLI installieren: https://learn.microsoft.com/cli/azure/install-azure-cli'
    $account = Invoke-Az @('account', 'show')
    $tenantId = $account.tenantId
    Write-Log "Angemeldet als $($account.user.name), Tenant $tenantId, Subscription «$($account.name)»"

    if (-not $OnlyCode) {
        # --- 1. API-App-Registrierung ----------------------------------------------------------------
        $api = @(Invoke-Az @('ad', 'app', 'list', '--display-name', $ApiAppName))[0]
        if (-not $api) {
            if ($PSCmdlet.ShouldProcess($ApiAppName, 'App-Registrierung anlegen')) {
                $api = Invoke-Az @('ad', 'app', 'create', '--display-name', $ApiAppName, '--sign-in-audience', 'AzureADMyOrg')
                Write-Log "App-Registrierung «$ApiAppName» angelegt ($($api.appId))" 'OK'
            }
        } else {
            Write-Log "App-Registrierung «$ApiAppName» vorhanden ($($api.appId))"
        }
        if ($api) {
            $apiAppId = $api.appId
            $identifierUri = "api://$apiAppId"
            $app = Invoke-Graph 'GET' "https://graph.microsoft.com/v1.0/applications/$($api.id)?`$select=identifierUris,api" $null
            $scopes = @($app.api.oauth2PermissionScopes)
            $patch = @{}
            if ($app.identifierUris -notcontains $identifierUri) { $patch.identifierUris = @($app.identifierUris) + $identifierUri }
            if (-not ($scopes | Where-Object value -eq 'user_impersonation')) {
                $patch.api = @{
                    oauth2PermissionScopes = @($scopes) + @{
                        id                      = [guid]::NewGuid().ToString()
                        value                   = 'user_impersonation'
                        type                    = 'User'
                        isEnabled               = $true
                        adminConsentDisplayName = 'QMS im Namen der Person aufrufen'
                        adminConsentDescription = 'Erlaubt dem QMS (SPFx), das QMS-Backend im Namen der angemeldeten Person aufzurufen.'
                        userConsentDisplayName  = 'QMS im Namen der Person aufrufen'
                        userConsentDescription  = 'Erlaubt dem QMS, das QMS-Backend in Ihrem Namen aufzurufen.'
                    }
                }
            }
            if ($patch.Count -gt 0 -and $PSCmdlet.ShouldProcess($ApiAppName, "Application ID URI $identifierUri und Scope user_impersonation setzen")) {
                Invoke-Graph 'PATCH' "https://graph.microsoft.com/v1.0/applications/$($api.id)" $patch | Out-Null
                Write-Log "Application ID URI und Scope gesetzt" 'OK'
            }
            # Service Principal (Unternehmensanwendung) – nötig für die API-Zugriffsanfrage aus SharePoint
            if (-not (Invoke-Az @('ad', 'sp', 'show', '--id', $apiAppId) -AllowFail) -and $PSCmdlet.ShouldProcess($ApiAppName, 'Service Principal anlegen')) {
                Invoke-Az @('ad', 'sp', 'create', '--id', $apiAppId) | Out-Null
                Write-Log 'Service Principal der API angelegt' 'OK'
            }
            $summary['Application ID URI'] = $identifierUri
            $summary['API Client-ID'] = $apiAppId
        }

        # --- 2. Azure-Ressourcen ---------------------------------------------------------------------
        if (-not (Invoke-Az @('group', 'show', '-n', $ResourceGroup) -AllowFail) -and $PSCmdlet.ShouldProcess($ResourceGroup, "Ressourcengruppe in $Location anlegen")) {
            Invoke-Az @('group', 'create', '-n', $ResourceGroup, '-l', $Location) | Out-Null
            Write-Log "Ressourcengruppe $ResourceGroup angelegt" 'OK'
        }
        if (-not (Invoke-Az @('storage', 'account', 'show', '-n', $StorageAccount, '-g', $ResourceGroup) -AllowFail) -and
            $PSCmdlet.ShouldProcess($StorageAccount, 'Storage Account anlegen')) {
            Invoke-Az @('storage', 'account', 'create', '-n', $StorageAccount, '-g', $ResourceGroup, '-l', $Location, '--sku', 'Standard_LRS',
                '--min-tls-version', 'TLS1_2', '--allow-blob-public-access', 'false') | Out-Null
            Write-Log "Storage Account $StorageAccount angelegt" 'OK'
        }
        $func = Invoke-Az @('functionapp', 'show', '-n', $FunctionAppName, '-g', $ResourceGroup) -AllowFail
        $appiArgs = @()
        if (-not $func -and $AppInsightsName) {
            $appi = Invoke-Az @('monitor', 'app-insights', 'component', 'show', '--app', $AppInsightsName, '-g', $ResourceGroup) -AllowFail
            if (-not $appi -and $PSCmdlet.ShouldProcess($AppInsightsName, 'Application Insights anlegen')) {
                $appi = Invoke-Az @('monitor', 'app-insights', 'component', 'create', '--app', $AppInsightsName, '-g', $ResourceGroup,
                    '-l', $Location, '--kind', 'web', '--application-type', 'web') -AllowFail
                if ($appi) { Write-Log "Application Insights $AppInsightsName angelegt" 'OK' }
                else { Write-Log "Application Insights $AppInsightsName konnte nicht angelegt werden – Azure vergibt den Namen selbst." 'WARN' }
            }
            if ($appi) { $appiArgs = @('--app-insights', $AppInsightsName) }
        }
        if (-not $func -and $PSCmdlet.ShouldProcess($FunctionAppName, 'Function App (Flex Consumption, Node 24) anlegen')) {
            $func = Invoke-Az (@('functionapp', 'create', '-n', $FunctionAppName, '-g', $ResourceGroup, '--storage-account', $StorageAccount,
                '--flexconsumption-location', $Location, '--runtime', 'node', '--runtime-version', '24') + $appiArgs) -AllowFail
            if (-not $func) {
                throw "Function App konnte nicht angelegt werden. Ist Flex Consumption in «$Location» verfügbar? Sonst -Location westeurope versuchen."
            }
            Write-Log "Function App $FunctionAppName angelegt" 'OK'
        }
        $miObjectId = $null
        if ($func -or $WhatIfPreference) {
            $identity = Invoke-Az @('functionapp', 'identity', 'show', '-n', $FunctionAppName, '-g', $ResourceGroup) -AllowFail
            if ((-not $identity -or -not $identity.principalId) -and $PSCmdlet.ShouldProcess($FunctionAppName, 'Systemzugewiesene Managed Identity aktivieren')) {
                $identity = Invoke-Az @('functionapp', 'identity', 'assign', '-n', $FunctionAppName, '-g', $ResourceGroup)
                Write-Log 'Managed Identity aktiviert' 'OK'
                Start-Sleep -Seconds 20 # Replikation in Entra ID abwarten
            }
            if ($identity) { $miObjectId = $identity.principalId }
        }
        $miAppId = if ($miObjectId) { (Invoke-Az @('ad', 'sp', 'show', '--id', $miObjectId)).appId } else { $null }
        if ($miAppId) {
            Write-Log "Managed Identity: Objekt-ID $miObjectId, App-ID $miAppId"
            $summary['Managed Identity App-ID'] = $miAppId
        }

        # --- 3. App-Rolle SharePoint Sites.Selected ------------------------------------------------------
        if ($miObjectId) {
            $spo = Invoke-Az @('ad', 'sp', 'show', '--id', $sharePointResourceAppId)
            $roleId = ($spo.appRoles | Where-Object value -eq 'Sites.Selected').id
            $assigned = (Invoke-Graph 'GET' "https://graph.microsoft.com/v1.0/servicePrincipals/$miObjectId/appRoleAssignments" $null).value
            if (-not ($assigned | Where-Object { $_.appRoleId -eq $roleId -and $_.resourceId -eq $spo.id })) {
                if ($PSCmdlet.ShouldProcess('Managed Identity', 'SharePoint Sites.Selected zuweisen')) {
                    Invoke-Graph 'POST' "https://graph.microsoft.com/v1.0/servicePrincipals/$miObjectId/appRoleAssignments" @{
                        principalId = $miObjectId; resourceId = $spo.id; appRoleId = $roleId
                    } | Out-Null
                    Write-Log 'SharePoint Sites.Selected zugewiesen' 'OK'
                }
            } else {
                Write-Log 'SharePoint Sites.Selected bereits zugewiesen'
            }
        }

        # --- 4. Zugriff auf die QMS-Site(s) --------------------------------------------------------------
        if ($miAppId) {
            if (-not $PnPClientId) {
                Write-Log 'Schritt 4 übersprungen: -PnPClientId fehlt (PnP-App mit Sites.FullControl.All).' 'WARN'
            } else {
                Import-Module PnP.PowerShell -ErrorAction Stop
                foreach ($site in $SiteUrl) {
                    Connect-PnPOnline -Url $site -ClientId $PnPClientId -Interactive
                    $existing = @(Get-PnPAzureADAppSitePermission -Site $site -AppIdentity $miAppId -ErrorAction SilentlyContinue)[0]
                    if (-not $existing -and $PSCmdlet.ShouldProcess($site, 'Managed Identity Zugriff (Write) gewähren')) {
                        $existing = Grant-PnPAzureADAppSitePermission -AppId $miAppId -DisplayName $ApiAppName -Site $site -Permissions Write
                        Write-Log "$site`: Write gewährt" 'OK'
                    }
                    if ($existing -and $SitePermission -eq 'FullControl' -and ($existing.Roles -notcontains 'fullcontrol') -and
                        $PSCmdlet.ShouldProcess($site, 'Berechtigung auf FullControl erhöhen (nur diese Site)')) {
                        Set-PnPAzureADAppSitePermission -Site $site -PermissionId $existing.Id -Permissions FullControl | Out-Null
                        Write-Log "$site`: FullControl gesetzt" 'OK'
                    } elseif ($existing) {
                        Write-Log "$site`: Zugriff vorhanden ($($existing.Roles -join ', '))"
                    }
                }
            }
        }

        # --- 5. Exchange: Mail.Send nur für das Absenderpostfach ---------------------------------------------
        if ($SenderMailbox -and $miAppId -and -not $SkipExchange) {
            Import-Module ExchangeOnlineManagement -ErrorAction Stop
            Connect-ExchangeOnline -ShowBanner:$false
            $scopeName = 'QMS Absender'
            if (-not (Get-ServicePrincipal -Identity $miAppId -ErrorAction SilentlyContinue) -and
                $PSCmdlet.ShouldProcess($miAppId, 'Exchange-Service-Principal anlegen')) {
                New-ServicePrincipal -AppId $miAppId -ObjectId $miObjectId -DisplayName $ApiAppName | Out-Null
                Write-Log 'Exchange-Service-Principal angelegt' 'OK'
            }
            if (-not (Get-ManagementScope -Identity $scopeName -ErrorAction SilentlyContinue) -and
                $PSCmdlet.ShouldProcess($scopeName, "Management Scope für $SenderMailbox anlegen")) {
                New-ManagementScope -Name $scopeName -RecipientRestrictionFilter "PrimarySmtpAddress -eq '$SenderMailbox'" | Out-Null
                Write-Log "Management Scope «$scopeName» angelegt" 'OK'
            }
            $ids = @($miAppId, $miObjectId, $ApiAppName)
            $assignment = @(Get-ManagementRoleAssignment -Role 'Application Mail.Send' -ErrorAction SilentlyContinue |
                    Where-Object { $ids -contains $_.RoleAssignee -or $ids -contains $_.RoleAssigneeName })
            if ($assignment.Count -gt 0) {
                Write-Log 'Application Mail.Send bereits zugewiesen'
            } elseif ($PSCmdlet.ShouldProcess($miAppId, "Application Mail.Send auf «$scopeName» beschränkt zuweisen")) {
                try {
                    New-ManagementRoleAssignment -App $miAppId -Role 'Application Mail.Send' -CustomResourceScope $scopeName | Out-Null
                    Write-Log 'Application Mail.Send (beschränkt) zugewiesen' 'OK'
                } catch {
                    Write-Log "Mail.Send-Zuweisung: $($_.Exception.Message) (bereits vorhanden?)" 'WARN'
                }
            }
            Write-Log "Prüfen: Test-ServicePrincipalAuthorization -Identity $miAppId -Resource $SenderMailbox"
            Disconnect-ExchangeOnline -Confirm:$false
        } elseif (-not $SenderMailbox) {
            Write-Log 'Kein -SenderMailbox: das Backend versendet keine Mails.' 'WARN'
        }

        # --- 6. App-Einstellungen und CORS -------------------------------------------------------------------
        if ($api -and ($func -or $WhatIfPreference)) {
            $settings = @(
                "QMS_TENANT_ID=$tenantId",
                "QMS_API_AUDIENCE=api://$($api.appId),$($api.appId)",
                "QMS_SITE_URLS=$($SiteUrl -join ',')",
                "QMS_SENDER_MAILBOX=$SenderMailbox",
                "QMS_LANGUAGE=$Language",
                "QMS_REMINDER_SCHEDULE=$ReminderSchedule",
                "QMS_REMINDER_HORIZON_DAYS=$ReminderHorizonDays"
            )
            if ($PSCmdlet.ShouldProcess($FunctionAppName, 'App-Einstellungen setzen')) {
                Invoke-Az (@('functionapp', 'config', 'appsettings', 'set', '-n', $FunctionAppName, '-g', $ResourceGroup, '--settings') + $settings) | Out-Null
                Write-Log 'App-Einstellungen gesetzt' 'OK'
            }
            $origin = "https://$TenantName.sharepoint.com"
            $cors = Invoke-Az @('functionapp', 'cors', 'show', '-n', $FunctionAppName, '-g', $ResourceGroup) -AllowFail
            if ((-not $cors -or $cors.allowedOrigins -notcontains $origin) -and $PSCmdlet.ShouldProcess($FunctionAppName, "CORS für $origin")) {
                Invoke-Az @('functionapp', 'cors', 'add', '-n', $FunctionAppName, '-g', $ResourceGroup, '--allowed-origins', $origin) | Out-Null
                Write-Log "CORS für $origin gesetzt" 'OK'
            }
        }
    }

    # --- 7. Code bauen, testen, veröffentlichen ----------------------------------------------------------------
    if (-not $SkipCode -and (Test-Path $PackagePath)) {
        $zip = (Resolve-Path $PackagePath).Path
        if ($PSCmdlet.ShouldProcess($FunctionAppName, "Paket $zip veröffentlichen")) {
            Invoke-Az @('functionapp', 'deployment', 'source', 'config-zip', '-g', $ResourceGroup, '-n', $FunctionAppName, '--src', $zip) | Out-Null
            Write-Log "Backend aus $zip veröffentlicht" 'OK'
        }
    } elseif (-not $SkipCode -and -not (Test-Path $BackendPath)) {
        Write-Log "Kein Paket ($PackagePath) und kein Repo-Ordner ($BackendPath) gefunden – Code nicht veröffentlicht." 'WARN'
    } elseif (-not $SkipCode) {
        Assert-Tool 'npm' 'Node.js 22 installieren.'
        Assert-Tool 'func' 'Azure Functions Core Tools v4 installieren: npm i -g azure-functions-core-tools@4'
        $backend = (Resolve-Path $BackendPath).Path
        if ($PSCmdlet.ShouldProcess($FunctionAppName, "Backend aus $backend bauen, testen und veröffentlichen")) {
            Push-Location $backend
            try {
                & npm ci; if ($LASTEXITCODE -ne 0) { throw 'npm ci fehlgeschlagen' }
                & npm test; if ($LASTEXITCODE -ne 0) { throw 'Tests fehlgeschlagen – nichts veröffentlicht' }
                & npm prune --omit=dev; if ($LASTEXITCODE -ne 0) { throw 'npm prune fehlgeschlagen' }
                # Kein Build in Azure: der Code nutzt ../src/common, das nicht mit hochgeladen wird
                & func azure functionapp publish $FunctionAppName --no-build
                if ($LASTEXITCODE -ne 0) { throw 'func publish fehlgeschlagen' }
                Write-Log 'Backend veröffentlicht' 'OK'
            } finally {
                & npm ci --silent | Out-Null # Entwicklungsabhängigkeiten wiederherstellen
                Pop-Location
            }
        }
    }

    $summary['Backend-URL (QMS Einrichtung → 6 · Backend)'] = "https://$FunctionAppName.azurewebsites.net/api"
    Write-Log '--- Fertig. Werte für die Einrichtung: ---' 'OK'
    $summary.GetEnumerator() | ForEach-Object { Write-Log ("{0}: {1}" -f $_.Key, $_.Value) 'OK' }
    Write-Log 'Nächste Schritte: SharePoint Admin Center → Erweitert → API-Zugriff → «QMS Backend / user_impersonation» genehmigen;'
    Write-Log 'dann QMS Einrichtung → 6 · Backend: URL und Application ID URI eintragen, «Speichern und testen»;'
    Write-Log 'dann ./Set-QmsPermissions.ps1 -BackendMode (zuerst mit -WhatIf).'
}
catch {
    Write-Log $_.Exception.Message 'ERROR'
    throw
}
