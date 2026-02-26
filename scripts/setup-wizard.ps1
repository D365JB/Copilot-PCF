param(
    [string]$EnvironmentUrl,
    [string]$SolutionZip,
    [string]$AgentKey,
    [string]$Scenario,
    [switch]$Auto
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Title {
    param([string]$Text)
    Write-Host ""
    Write-Host "=== $Text ===" -ForegroundColor Cyan
}

function Write-Step {
    param([string]$Text)
    Write-Host "[STEP] $Text" -ForegroundColor Yellow
}

function Write-Ok {
    param([string]$Text)
    Write-Host "[OK]   $Text" -ForegroundColor Green
}

function Write-Warn {
    param([string]$Text)
    Write-Host "[WARN] $Text" -ForegroundColor DarkYellow
}

function Write-Info {
    param([string]$Text)
    Write-Host "[INFO] $Text"
}

function Confirm-Step {
    param(
        [string]$Prompt,
        [switch]$DefaultYes
    )

    if ($Auto) {
        return $true
    }

    $defaultHint = if ($DefaultYes) { "Y/n" } else { "y/N" }
    $value = Read-Host "$Prompt [$defaultHint]"
    if ([string]::IsNullOrWhiteSpace($value)) {
        return [bool]$DefaultYes
    }

    return $value.Trim().ToLowerInvariant().StartsWith("y")
}

function Ensure-Command {
    param([string]$Name)
    $exists = Get-Command $Name -ErrorAction SilentlyContinue
    if (-not $exists) {
        throw "Required command '$Name' was not found in PATH."
    }
}

function Invoke-StepCommand {
    param(
        [string]$Label,
        [scriptblock]$Command
    )

    Write-Step $Label
    $global:LASTEXITCODE = 0
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed with exit code $LASTEXITCODE"
    }
    Write-Ok "$Label completed"
}

function Get-InputOrPrompt {
    param(
        [string]$Value,
        [string]$Prompt,
        [string]$DefaultValue
    )

    if (-not [string]::IsNullOrWhiteSpace($Value)) {
        return $Value
    }

    if ($Auto) {
        return $DefaultValue
    }

    $fullPrompt = if ([string]::IsNullOrWhiteSpace($DefaultValue)) {
        $Prompt
    } else {
        "$Prompt [$DefaultValue]"
    }

    $inputValue = Read-Host $fullPrompt
    if ([string]::IsNullOrWhiteSpace($inputValue)) {
        return $DefaultValue
    }

    return $inputValue
}

function Run-PrereqChecks {
    Write-Title "Prerequisite Checks"
    Ensure-Command "dotnet"
    Ensure-Command "npm"
    Ensure-Command "pac"
    Write-Ok "dotnet, npm, and pac are available"

    Invoke-StepCommand "Check PAC auth profiles" {
        pac auth list | Out-String | Write-Host
    }
}

function Run-Build {
    Write-Title "Build Artifacts"

    Invoke-StepCommand "Build Dataverse broker plugin" {
        dotnet build .\DataverseAgentBroker\src\Contoso.Copilot.Broker\Contoso.Copilot.Broker.csproj
    }

    Invoke-StepCommand "Build PCF control" {
        npm run build
    }
}

function Run-SolutionImport {
    Write-Title "Managed Solution Import"

    $zipPath = Get-InputOrPrompt -Value $SolutionZip -Prompt "Enter managed solution zip path (or leave blank to skip)" -DefaultValue ""
    if ([string]::IsNullOrWhiteSpace($zipPath)) {
        Write-Warn "No solution zip provided. Skipping import."
        return
    }

    if (-not (Test-Path $zipPath)) {
        throw "Solution zip not found: $zipPath"
    }

    $targetUrl = Get-InputOrPrompt -Value $EnvironmentUrl -Prompt "Enter Dataverse environment URL" -DefaultValue ""
    if ([string]::IsNullOrWhiteSpace($targetUrl)) {
        throw "Environment URL is required for import."
    }

    Invoke-StepCommand "Ensure PAC auth profile for environment" {
        pac auth create --url $targetUrl | Out-String | Write-Host
    }

    Invoke-StepCommand "Import managed solution" {
        pac solution import --path $zipPath --async
    }
}

function Run-AgentConfigSetup {
    Write-Title "Agent Configuration Template"

    $agent = Get-InputOrPrompt -Value $AgentKey -Prompt "Agent key from Copilot Studio" -DefaultValue "sales-coach-v1"
    $scenarioValue = Get-InputOrPrompt -Value $Scenario -Prompt "Scenario label" -DefaultValue "OpportunityFormAssist"

    $configObject = [ordered]@{
        agentKey = $agent
        scenario = $scenarioValue
        invokeApiName = "new_InvokeAgent"
        actionApiName = "new_RunAgentAction"
    }

    $configDir = Join-Path (Get-Location) "DataverseAgentBroker\config"
    if (-not (Test-Path $configDir)) {
        New-Item -Path $configDir -ItemType Directory | Out-Null
    }

    $configPath = Join-Path $configDir "agent-config.generated.json"
    $configObject | ConvertTo-Json -Depth 5 | Set-Content -Path $configPath -Encoding UTF8
    Write-Ok "Generated agent config: $configPath"

    Write-Info "Paste this JSON into the PCF property 'AgentConfigJson' on your model-driven form."
}

function Run-RegistrationHealthCheck {
    Write-Title "InvokeAgent Registration Check"

    $targetUrl = Get-InputOrPrompt -Value $EnvironmentUrl -Prompt "Dataverse environment URL for verification" -DefaultValue ""
    if ([string]::IsNullOrWhiteSpace($targetUrl)) {
        Write-Warn "No environment URL provided. Skipping registration check."
        return
    }

    Invoke-StepCommand "Ensure PAC auth profile for verification environment" {
        pac auth create --url $targetUrl | Out-String | Write-Host
    }

    $apiFetch = '<fetch><entity name="customapi"><attribute name="uniquename"/><filter><condition attribute="uniquename" operator="in"><value>new_InvokeAgent</value><value>new_RunAgentAction</value></condition></filter></entity></fetch>'
    $stepFetch = '<fetch><entity name="sdkmessageprocessingstep"><attribute name="name"/><link-entity name="sdkmessage" from="sdkmessageid" to="sdkmessageid" alias="msg"><attribute name="name" alias="messagename"/><filter><condition attribute="name" operator="in"><value>new_InvokeAgent</value><value>new_RunAgentAction</value></condition></filter></link-entity></entity></fetch>'

    Write-Step "Check Custom APIs"
    $apiOut = (pac org fetch --xml $apiFetch | Out-String)
    $hasInvokeApi = $apiOut -match 'new_InvokeAgent'
    $hasActionApi = $apiOut -match 'new_RunAgentAction'
    if ($hasInvokeApi) { Write-Ok "Custom API present: new_InvokeAgent" } else { Write-Warn "Missing Custom API: new_InvokeAgent" }
    if ($hasActionApi) { Write-Ok "Custom API present: new_RunAgentAction" } else { Write-Warn "Missing Custom API: new_RunAgentAction" }

    Write-Step "Check plugin steps"
    $stepOut = (pac org fetch --xml $stepFetch | Out-String)
    $hasInvokeStep = $stepOut -match 'new_InvokeAgent'
    $hasActionStep = $stepOut -match 'new_RunAgentAction'
    if ($hasInvokeStep) { Write-Ok "Plugin step present for new_InvokeAgent" } else { Write-Warn "Missing plugin step for new_InvokeAgent" }
    if ($hasActionStep) { Write-Ok "Plugin step present for new_RunAgentAction" } else { Write-Warn "Missing plugin step for new_RunAgentAction" }

    if ($hasInvokeApi -and $hasActionApi -and $hasInvokeStep -and $hasActionStep) {
        Write-Ok "InvokeAgent registration check passed."
    } else {
        Write-Warn "InvokeAgent registration is incomplete. Use DataverseAgentBroker/REGISTRATION-CHECKLIST.md to add missing items."
    }
}

function Run-ManualDataverseSteps {
    Write-Title "Dataverse Admin Steps"
    Write-Info "Complete Custom API and plugin step registration using:"
    Write-Host " - DataverseAgentBroker/REGISTRATION-CHECKLIST.md"
    Write-Host " - TEAM-SETUP.md"
}

function Run-ValidationTips {
    Write-Title "Post-Install Validation"
    Write-Host "1) Open a record form containing the CopilotAgentControl"
    Write-Host "2) Click 'Run Copilot Agent'"
    Write-Host "3) Confirm summary + suggested actions render"
    Write-Host "4) Execute one action and verify Dataverse update"
    Write-Host "5) Review plugin trace logs"
}

try {
    Write-Title "Copilot Studio + PCF Setup Wizard"
    Write-Info "Workspace: $(Get-Location)"

    Run-PrereqChecks

    if (Confirm-Step -Prompt "Build broker and PCF now?" -DefaultYes) {
        Run-Build
    }

    if (Confirm-Step -Prompt "Import managed solution now?" -DefaultYes) {
        Run-SolutionImport
    }

    if (Confirm-Step -Prompt "Generate AgentConfigJson template now?" -DefaultYes) {
        Run-AgentConfigSetup
    }

    if (Confirm-Step -Prompt "Run InvokeAgent registration verification now?" -DefaultYes) {
        Run-RegistrationHealthCheck
    }

    Run-ManualDataverseSteps
    Run-ValidationTips

    Write-Title "Wizard Complete"
    Write-Ok "Setup flow finished."
} catch {
    Write-Host "" -ForegroundColor Red
    Write-Host "Wizard failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
