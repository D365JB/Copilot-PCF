param(
    [string]$ResourceGroup  = "rg-copilot-pcf-wizard",
    [string]$AppName        = "copilot-pcf-wizard",
    [string]$Location       = "eastus2",
    [string]$Subscription   = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Title { param([string]$T) Write-Host ""; Write-Host "=== $T ===" -ForegroundColor Cyan }
function Write-Ok    { param([string]$T) Write-Host "[OK]   $T" -ForegroundColor Green }
function Write-Info  { param([string]$T) Write-Host "[INFO] $T" }
function Write-Warn  { param([string]$T) Write-Host "[WARN] $T" -ForegroundColor DarkYellow }

$WizardDir = Join-Path $PSScriptRoot "..\wizard-static"

try {
    # ── 1. Azure CLI check ──────────────────────────────────────
    Write-Title "Deploying Wizard to Azure Static Web Apps"
    Write-Info "Wizard source: $WizardDir"

    if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
        throw "Azure CLI not found. Install from https://docs.microsoft.com/cli/azure/install-azure-cli"
    }

    # ── 2. Install SWA CLI ──────────────────────────────────────
    Write-Title "Ensuring Static Web Apps CLI"
    if (-not (Get-Command swa -ErrorAction SilentlyContinue)) {
        Write-Info "Installing @azure/static-web-apps-cli globally..."
        npm install -g @azure/static-web-apps-cli
    }
    Write-Ok "swa CLI available"

    # ── 3. Azure login ──────────────────────────────────────────
    Write-Title "Azure Auth"
    Write-Info "Checking Azure login status..."
    $account = az account show 2>$null | ConvertFrom-Json -ErrorAction SilentlyContinue
    if (-not $account) {
        Write-Info "Not logged in. Opening browser login..."
        az login | Out-Null
        $account = az account show | ConvertFrom-Json
    }
    Write-Ok "Logged in as: $($account.user.name)"
    Write-Ok "Subscription: $($account.name) ($($account.id))"

    if (-not [string]::IsNullOrWhiteSpace($Subscription)) {
        az account set --subscription $Subscription | Out-Null
        Write-Ok "Switched to subscription: $Subscription"
    }

    # ── 4. Resource group ───────────────────────────────────────
    Write-Title "Resource Group"
    $rgExists = az group exists --name $ResourceGroup | ConvertFrom-Json
    if (-not $rgExists) {
        Write-Info "Creating resource group $ResourceGroup in $Location..."
        az group create --name $ResourceGroup --location $Location | Out-Null
        Write-Ok "Resource group created"
    } else {
        Write-Ok "Resource group $ResourceGroup already exists"
    }

    # ── 5. Create Static Web App ────────────────────────────────
    Write-Title "Azure Static Web App"
    $existing = az staticwebapp list --resource-group $ResourceGroup --query "[?name=='$AppName']" | ConvertFrom-Json
    if ($existing.Count -eq 0) {
        Write-Info "Creating Static Web App: $AppName..."
        $swa = az staticwebapp create `
            --name $AppName `
            --resource-group $ResourceGroup `
            --location $Location `
            --sku Free `
            --output json | ConvertFrom-Json
        Write-Ok "Static Web App created"
    } else {
        Write-Ok "Static Web App $AppName already exists"
        $swa = $existing[0]
    }

    # ── 6. Get deployment token ─────────────────────────────────
    Write-Info "Retrieving deployment token..."
    $token = az staticwebapp secrets list `
        --name $AppName `
        --resource-group $ResourceGroup `
        --query "properties.apiKey" -o tsv
    Write-Ok "Deployment token retrieved"

    # ── 7. Deploy wizard files ──────────────────────────────────
    Write-Title "Deploying Wizard Files"
    Write-Info "Deploying from: $WizardDir"
    swa deploy $WizardDir --deployment-token $token --env production
    if ($LASTEXITCODE -ne 0) {
        throw "swa deploy failed with exit code $LASTEXITCODE"
    }
    Write-Ok "Deployment complete"

    # ── 8. Print URL ────────────────────────────────────────────
    Write-Title "Done!"
    $url = az staticwebapp show `
        --name $AppName `
        --resource-group $ResourceGroup `
        --query "defaultHostname" -o tsv
    Write-Ok "Wizard is live at: https://$url"
    Write-Host ""
    Write-Host "  Share this URL with your team:" -ForegroundColor White
    Write-Host "  https://$url" -ForegroundColor Cyan
    Write-Host ""

} catch {
    Write-Host ""
    Write-Host "Deployment failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
