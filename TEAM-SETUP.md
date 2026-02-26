# Copilot Studio Agent PCF - Team Plug-and-Play Setup

## Setup Wizard (start here)

> [https://nice-hill-0e448960f.4.azurestaticapps.net](https://nice-hill-0e448960f.4.azurestaticapps.net)

Use the hosted wizard above for step-by-step install instructions with copy-paste commands and an interactive config generator. No local tools required to view it.

### Wizard deployment options (important)

- **One-Click Install + Verify**: easiest path for non-technical users; runs build/import/fix/verify in one action.
- **Option A — Quick Push**: deploys PCF control only.
- **Option B — Full Install (Build + Import)**: builds and imports managed solution ZIP for PCF + plugin + Custom APIs.

For first-time org setup, use **Option B**.

The VS Code wizard now includes **Verify InvokeAgent Setup** in Deploy, which automatically checks Dataverse for:
- `new_InvokeAgent` and `new_RunAgentAction` Custom APIs
- plugin steps bound to both messages

After deployment, add/select a **Single line of text** field in your model-driven form, then set that field's component to **Copilot Agent Control**.

### Copilot Studio values source

- In Copilot Studio: **Channels** → **Web app** → **Microsoft 365 Agents SDK**.
- Copy **Connection string** into Dataverse plugin unsecure config as `CopilotRuntimeUrl`.
- For `AgentConfigJson`, enter your team-defined `agentKey`, `displayName`, and `scenario`.

---

This project provides a generic PCF control for Dynamics 365 model-driven forms.

## Goal

Allow makers/developers to plug different Copilot Studio agents into the same control **without changing code**.

## How it works

1. PCF reads `AgentConfigJson` and optional API names from control properties.
2. PCF calls Dataverse Custom API (server-side broker).
3. Broker calls Copilot Studio agent.
4. Broker returns normalized payload:
   - `summary`
   - `suggestedActions[]`
   - `adaptiveCards[]`
5. PCF renders content and can execute one-click suggested actions through a second Custom API.

## Control properties (in form designer)

- `BoundValue` (required host binding): bind to the selected single-line text field
- `InvokeApiName` (optional): default `new_InvokeAgent`
- `ActionApiName` (optional): default `new_RunAgentAction`
- `PlaceholderText` (optional): chat input placeholder
- `FallbackRecordId` (optional): fallback record id when page context is unavailable
- `AgentConfigJson` (recommended): JSON to identify agent and behavior

### `AgentConfigJson` example

```json
{
  "agentKey": "sales-coach-v1",
  "scenario": "OpportunityFormAssist",
  "invokeApiName": "new_InvokeAgent",
  "actionApiName": "new_RunAgentAction",
  "additionalContext": {
    "tone": "concise",
    "maxSuggestions": 3
  }
}
```

## Broker API contract

### Invoke API request fields expected from PCF

- `RecordId` (string)
- `EntityLogicalName` (string)
- `AgentKey` (string)
- `Scenario` (string)
- `Locale` (string)
- `AgentConfigJson` (string)

### Invoke API response expected by PCF

Either:
- direct JSON object, or
- `ResultJson` string containing this object:

```json
{
  "summary": "string",
  "suggestedActions": [
    { "id": "createTask", "label": "Create task", "payload": {} }
  ],
  "adaptiveCards": [
    { "id": "card1", "cardJson": { "type": "AdaptiveCard", "version": "1.5", "body": [] } }
  ],
  "traceId": "guid"
}
```

### Action API request fields expected from PCF

- `RecordId` (string)
- `ActionId` (string)
- `ActionPayloadJson` (string)
- `AgentKey` (string)

## Security requirements (server-side)

- Never call Copilot Studio directly from PCF with secrets.
- Keep credentials in server broker only (managed identity / app registration + secret store).
- Validate Dataverse permissions for current user and record before invoking agent or executing actions.
- Allowlist supported action ids in broker.
- Log `traceId`, user, record id, and action result.

## Dataverse broker setup (once per environment)

The reusable broker project is in `DataverseAgentBroker/`.

For an exact one-pass admin registration sequence, use:

- `DataverseAgentBroker/REGISTRATION-CHECKLIST.md`

If verification reports missing items, either:
- import a managed solution that includes plugin assembly + Custom APIs + steps, or
- complete the checklist manually in Plugin Registration Tool.

### Build plugin assembly

```powershell
dotnet build .\DataverseAgentBroker\src\Contoso.Copilot.Broker\Contoso.Copilot.Broker.csproj
```

Generated DLL:

- `DataverseAgentBroker/src/Contoso.Copilot.Broker/bin/Debug/net462/Contoso.Copilot.Broker.dll`

### Register plugin classes

Register both classes from the DLL:

- `Contoso.Copilot.Broker.Plugins.InvokeAgentPlugin`
- `Contoso.Copilot.Broker.Plugins.RunAgentActionPlugin`

### Create Custom APIs

1. Create `new_InvokeAgent` (unbound Action).
2. Add input/output parameters exactly as listed above.
3. Bind plugin step to `Contoso.Copilot.Broker.Plugins.InvokeAgentPlugin`.
4. Create `new_RunAgentAction` (unbound Action).
5. Add input/output parameters exactly as listed above.
6. Bind plugin step to `Contoso.Copilot.Broker.Plugins.RunAgentActionPlugin`.

### Plugin step configuration

Set plugin step **Unsecure Configuration** (example):

```json
{
  "CopilotRuntimeUrl": "https://<your-runtime-endpoint>",
  "CopilotScope": "api://<resource-app-id>/.default",
  "AllowedUpdateColumns": ["description", "new_nextstep", "new_priority"]
}
```

Set plugin step **Secure Configuration** (example):

```json
{
  "TenantId": "<entra-tenant-id>",
  "ClientId": "<app-registration-client-id>",
  "ClientSecret": "<client-secret>"
}
```

## Build

```powershell
npm install
npm run refreshTypes
npm run build
```

## Guided setup wizard

For the lowest-effort teammate onboarding flow, run:

- `scripts/setup-wizard.ps1`

Wizard docs:

- `scripts/SETUP-WIZARD.md`
