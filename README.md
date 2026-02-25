# Copilot Studio Agent PCF

A reusable **Power Apps Component Framework (PCF) control** that embeds a Copilot Studio agent as a native chat interface inside any Dynamics 365 model-driven form — no code changes needed to swap agents.

---

## What's included

| Folder | Contents |
|--------|----------|
| `CopilotAgentControl/` | PCF control (TypeScript) — renders the in-form chat UI |
| `DataverseAgentBroker/` | C# Dataverse plugin — brokers calls between the PCF and Copilot Studio |
| `vscode-extension/` | VS Code setup wizard — guides you through the full deployment |

---

## How it works

```
Dynamics 365 Form
  └─ PCF Control (CopilotAgentControl)
        └─ Dataverse Custom API (InvokeAgent)
              └─ C# Plugin (DataverseAgentBroker)
                    └─ Copilot Studio Runtime
```

1. The PCF control reads `AgentConfigJson` and optional API names from form properties.
2. On load, the control opens a chat session and sends an initial context summary to the agent.
3. Users type follow-up messages directly in the chat; the control maintains the conversation ID across turns.
4. The C# broker plugin receives each call, forwards it to Copilot Studio, and returns the agent's response.
5. The PCF renders agent replies as chat bubbles with optional quick-reply chips.

---

## Quick start (for new team members)

### Option 1 — VS Code Wizard (recommended)

1. Install the setup extension from the VSIX in [Releases](https://github.com/D365JB/Copilot-PCF/releases).
2. In VS Code: `Ctrl+Shift+P` → **Copilot PCF: Open Setup Wizard**
3. Follow the wizard — it clones, installs tools, configures, builds, and deploys for you.

### Option 2 — Manual

**Prerequisites**
- [Node.js 18+](https://nodejs.org)
- [Power Platform CLI (`pac`)](https://learn.microsoft.com/en-us/power-platform/developer/cli/introduction)
- [.NET Framework 4.6.2 SDK](https://dotnet.microsoft.com/en-us/download/dotnet-framework/net462)
- Git

```powershell
# 1 — Clone
git clone https://github.com/D365JB/Copilot-PCF.git
cd Copilot-PCF

# 2 — Build the PCF control
npm install
npm run build

# 3 — Push PCF to your Dataverse environment
pac auth create --url https://YOUR-ORG.crm.dynamics.com
pac pcf push --publisher-prefix new

# 4 — Build & deploy the broker plugin
cd DataverseAgentBroker/src/Contoso.Copilot.Broker
dotnet build
# Register the DLL in Plugin Registration Tool, then create the Custom APIs:
#   new_InvokeAgent   →  InvokeAgentPlugin
#   new_RunAgentAction → RunAgentActionPlugin
```

---

## PCF control properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `AgentConfigJson` | string | — | JSON identifying the agent and scenario (see below) |
| `InvokeApiName` | string | `new_InvokeAgent` | Dataverse Custom API name for invoking the agent |
| `ActionApiName` | string | `new_RunAgentAction` | Dataverse Custom API name for executing suggested actions |
| `PlaceholderText` | string | `Ask me anything…` | Placeholder shown in the chat input box |
| `FallbackRecordId` | string | — | Record ID to use when page context is unavailable |

### `AgentConfigJson` example

```json
{
  "agentKey": "sales-coach-v1",
  "scenario": "OpportunityFormAssist",
  "additionalContext": {
    "tone": "concise",
    "maxSuggestions": 3
  }
}
```

---

## Broker plugin API contract

### `new_InvokeAgent` — input parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `RecordId` | string | Current record GUID |
| `EntityLogicalName` | string | Table logical name |
| `AgentKey` | string | Identifies which Copilot Studio agent to call |
| `Scenario` | string | Context hint passed to the agent |
| `Locale` | string | User locale (e.g. `en-US`) |
| `AgentConfigJson` | string | Full config JSON from the PCF property |
| `UserMessage` | string | The user's typed message (multi-turn) |
| `ConversationId` | string | Session ID to maintain conversation continuity |

### `new_InvokeAgent` — output parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `ResultJson` | string | Full JSON response from the agent |
| `ConversationId` | string | Conversation ID to pass back on the next turn |

---

## Configuration

Copy `DataverseAgentBroker/config/agent-config.generated.json` and fill in your Copilot Studio endpoint details. The setup wizard generates this file for you automatically.

---

## Contributing

Pull requests are welcome. For major changes please open an issue first.

---

## License

MIT
