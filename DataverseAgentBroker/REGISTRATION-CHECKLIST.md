# Dynamics CE Registration Checklist (One Pass)

Use this checklist to register the broker once per environment with consistent settings.

## 1) Build artifact

- Build command:

```powershell
dotnet build .\DataverseAgentBroker\src\Contoso.Copilot.Broker\Contoso.Copilot.Broker.csproj
```

- DLL to register:
  - `DataverseAgentBroker/src/Contoso.Copilot.Broker/bin/Debug/net462/Contoso.Copilot.Broker.dll`

## 2) Register plugin assembly/classes

Register both classes from the assembly:

- `Contoso.Copilot.Broker.Plugins.InvokeAgentPlugin`
- `Contoso.Copilot.Broker.Plugins.RunAgentActionPlugin`

## 3) Create Custom API: `new_InvokeAgent`

- Type: Unbound Action
- Is Private: `false`
- Allowed Custom Processing Step Type: `Sync and Async`

### Input parameters

| Name | Type | Required |
|---|---|---|
| `RecordId` | String | Yes |
| `EntityLogicalName` | String | Yes |
| `AgentKey` | String | No |
| `Scenario` | String | No |
| `Locale` | String | No |
| `AgentConfigJson` | String (Multiple lines) | No |

### Output parameters

| Name | Type |
|---|---|
| `ResultJson` | String (Multiple lines) |

### Processing step

- Message: `new_InvokeAgent`
- Primary Entity: none (unbound)
- Event Pipeline Stage: `MainOperation` (30)
- Execution Mode: `Synchronous`
- Run in User's Context: `Calling User`
- Class: `Contoso.Copilot.Broker.Plugins.InvokeAgentPlugin`

## 4) Create Custom API: `new_RunAgentAction`

- Type: Unbound Action
- Is Private: `false`
- Allowed Custom Processing Step Type: `Sync and Async`

### Input parameters

| Name | Type | Required |
|---|---|---|
| `RecordId` | String | Yes |
| `ActionId` | String | Yes |
| `ActionPayloadJson` | String (Multiple lines) | No |
| `AgentKey` | String | No |

### Output parameters

| Name | Type |
|---|---|
| `ResultJson` | String (Multiple lines) |

### Processing step

- Message: `new_RunAgentAction`
- Primary Entity: none (unbound)
- Event Pipeline Stage: `MainOperation` (30)
- Execution Mode: `Synchronous`
- Run in User's Context: `Calling User`
- Class: `Contoso.Copilot.Broker.Plugins.RunAgentActionPlugin`

## 5) Plugin step config values

### Unsecure Configuration

```json
{
  "CopilotRuntimeUrl": "https://<your-runtime-endpoint>",
  "CopilotScope": "api://<resource-app-id>/.default",
  "AllowedUpdateColumns": ["description", "new_nextstep", "new_priority"]
}
```

### Secure Configuration

```json
{
  "TenantId": "<entra-tenant-id>",
  "ClientId": "<app-registration-client-id>",
  "ClientSecret": "<client-secret>"
}
```

## 6) PCF property mapping on form

Set these control inputs:

- `InvokeApiName = new_InvokeAgent`
- `ActionApiName = new_RunAgentAction`
- `RunButtonText = Run Copilot Agent` (or custom)
- `AgentConfigJson` with your team agent key/scenario

Example:

```json
{
  "agentKey": "sales-coach-v1",
  "scenario": "OpportunityFormAssist",
  "invokeApiName": "new_InvokeAgent",
  "actionApiName": "new_RunAgentAction"
}
```

## 7) Smoke test (admin)

1. Open a record form with the PCF control.
2. Click **Run Copilot Agent**.
3. Verify summary text appears.
4. Click a suggested action.
5. Confirm expected Dataverse artifact was created/updated.
6. Validate plugin trace log for `traceId` and caller context.

## 8) ALM handoff checklist

- Include in solution:
  - Plugin Assembly + Steps
  - Custom APIs + Request/Response Parameters
  - PCF control + form customizations
- Environment variables/secrets handled per environment.
- Validate non-prod then promote to prod through managed solution.
