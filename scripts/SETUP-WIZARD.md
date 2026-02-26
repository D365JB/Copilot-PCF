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
5. Verifies Dataverse registration for `new_InvokeAgent` / `new_RunAgentAction` APIs and plugin steps.
6. Points admins to registration and validation checklists when anything is missing.

## Used by VS Code extension

The VS Code setup extension "Full Install (Build + Import)" action calls this script in `-Auto` mode with:

- `-EnvironmentUrl`
- `-SolutionZip`

This keeps extension and script behavior aligned for org deployment.

The VS Code wizard also exposes:
- **One-Click Install + Verify**: runs build/import/fix/verify in a single action for non-technical users.
- **Verify InvokeAgent Setup**: checks if required Custom APIs and plugin steps exist.
- **Auto-Fix InvokeAgent Setup**: if missing, attempts managed solution import automatically (local ZIP first, then latest GitHub release ZIP), then re-verifies.

## Notes

- If no `SolutionZip` is provided, import step is skipped.
- The script now checks and reports missing Custom APIs/plugin steps automatically.
- Creating missing APIs/steps is still performed through solution import or manual registration from `DataverseAgentBroker/REGISTRATION-CHECKLIST.md`.
- Generated agent config JSON should be pasted into the PCF `AgentConfigJson` property on the form.
