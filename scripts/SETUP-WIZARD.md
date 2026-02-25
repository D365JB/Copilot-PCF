# Setup Wizard

Use this wizard to guide teammates through install/configure/validate for the Copilot Studio + Dynamics PCF integration.

## Interactive mode

```powershell
pwsh .\scripts\setup-wizard.ps1
```

or Windows PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-wizard.ps1
```

## Auto mode (non-interactive)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-wizard.ps1 `
  -Auto `
  -EnvironmentUrl "https://<org>.crm.dynamics.com" `
  -SolutionZip "C:\path\to\ManagedSolution.zip" `
  -AgentKey "sales-coach-v1" `
  -Scenario "OpportunityFormAssist"
```

## What it does

1. Checks prerequisites (`dotnet`, `npm`, `pac`).
2. Builds broker plugin and PCF control.
3. Optionally imports a managed solution.
4. Generates `DataverseAgentBroker/config/agent-config.generated.json`.
5. Points admins to registration and validation checklists.

## Notes

- If no `SolutionZip` is provided, import step is skipped.
- Custom API + plugin step registration still follows `DataverseAgentBroker/REGISTRATION-CHECKLIST.md`.
- Generated agent config JSON should be pasted into the PCF `AgentConfigJson` property on the form.
