# Dataverse Agent Broker (Custom API Plugins)

This folder contains a reusable plugin-based broker for model-driven apps:

- `new_InvokeAgent` → calls Copilot Studio agent runtime and returns normalized response JSON.
- `new_RunAgentAction` → executes allowlisted one-click actions (`createTask`, `draftEmail`, `updateField`).

The broker is generic and designed for team plug-and-play via `AgentKey` and `AgentConfigJson`.

## Project layout

- `src/Contoso.Copilot.Broker/Contoso.Copilot.Broker.csproj`
- `src/Contoso.Copilot.Broker/Plugins/InvokeAgentPlugin.cs`
- `src/Contoso.Copilot.Broker/Plugins/RunAgentActionPlugin.cs`
- `src/Contoso.Copilot.Broker/Services/CopilotStudioClient.cs`
- `src/Contoso.Copilot.Broker/Models/Contracts.cs`
- `src/Contoso.Copilot.Broker/Security/DataverseSecurity.cs`
- `src/Contoso.Copilot.Broker/Configuration/PluginSettings.cs`

## Custom API definitions

Register these Custom APIs in Dataverse and bind the plugin classes below.

### 1) `new_InvokeAgent`

**Input parameters (all string):**

- `RecordId`
- `EntityLogicalName`
- `AgentKey`
- `Scenario`
- `Locale`
- `AgentConfigJson`

**Output parameters:**

- `ResultJson` (string)

**Plugin class:**

- `Contoso.Copilot.Broker.Plugins.InvokeAgentPlugin`

### 2) `new_RunAgentAction`

**Input parameters (all string):**

- `RecordId`
- `ActionId`
- `ActionPayloadJson`
- `AgentKey`

**Output parameters:**

- `ResultJson` (string)

**Plugin class:**

- `Contoso.Copilot.Broker.Plugins.RunAgentActionPlugin`

## Plugin secure/unsecure configuration

Use plugin step configuration JSON.

### Unsecure config example

```json
{
  "CopilotRuntimeUrl": "https://<your-runtime-endpoint>",
  "CopilotScope": "api://<resource-app-id>/.default",
  "AllowedUpdateColumns": ["description", "new_nextstep", "new_priority"]
}
```

### Secure config example

```json
{
  "TenantId": "<entra-tenant-id>",
  "ClientId": "<app-registration-client-id>",
  "ClientSecret": "<client-secret>"
}
```

## Security notes

- Never store Copilot credentials in PCF.
- Plugin validates user has record read access before agent invocation.
- Action plugin only executes allowlisted actions and validates write access where needed.
- Keep `AllowedUpdateColumns` minimal.

## Build

```powershell
cd DataverseAgentBroker\src\Contoso.Copilot.Broker
dotnet build
```
