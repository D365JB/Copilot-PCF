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

1. Download `copilot-agent-pcf-setup-1.3.0.vsix` from [Releases](https://github.com/D365JB/Copilot-PCF/releases).
2. In VS Code open **Extensions** → **...** (top-right) → **Install from VSIX...**.
3. Select the downloaded `.vsix` file and click **Install**.
4. In VS Code: `Ctrl+Shift+P` → **Copilot PCF: Open Setup Wizard**
3. Follow the wizard deployment choice:
  - **One-Click Install + Verify**: recommended for non-technical users; builds, imports/fixes, and verifies automatically.
  - **Option A — Quick Push**: deploys PCF control only (UI testing path).
  - **Option B — Full Install (Build + Import)**: builds and imports a managed solution ZIP (PCF + plugin + Custom APIs).
4. In **Deploy**, run **Verify InvokeAgent Setup** to automatically confirm required Custom APIs and plugin steps exist.
5. If verification fails, run **Auto-Fix InvokeAgent Setup** to auto-import a managed solution (local file or latest release asset) and re-check.

### Option 1.5 — Blended onboarding (best for non-PowerShell users)

1. Open the hosted guide: `https://nice-hill-0e448960f.4.azurestaticapps.net/`
2. Use it as a checklist for values/sources.
3. Execute actions in the VS Code wizard buttons (build/connect/deploy) — no manual PowerShell required.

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

> `pac pcf push` does **not** deploy the Dataverse plugin assembly or Custom APIs.
> Use managed solution import (or manual registration) for full install.

After deployment, open your model-driven form, add/select a **Single line of text** field, then assign **Copilot Agent Control** as the field component.

---

## PCF control properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `BoundValue` | string | — | Bound single-line text field used to host the control in model-driven forms |
| `AgentConfigJson` | string | — | JSON identifying the agent and scenario (see below) |
| `InvokeApiName` | string | `new_InvokeAgent` | Dataverse Custom API name for invoking the agent |
| `ActionApiName` | string | `new_RunAgentAction` | Dataverse Custom API name for executing suggested actions |
| `PlaceholderText` | string | `Ask a question...` | Placeholder shown in the chat input box |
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

### Where to get values from Copilot Studio

- Open your agent in Copilot Studio.
- Go to **Channels** → **Web app** → **Microsoft 365 Agents SDK**.
- Copy the **Connection string** and set it as plugin unsecure config `CopilotRuntimeUrl`.
- In `AgentConfigJson`, use:
  - `agentKey`: your own routing alias (not copied from Copilot Studio UI)
  - `displayName`: button label shown in the form
  - `scenario`: context/topic label your broker expects

### Copilot Studio readiness checklist

Before running the wizard deploy steps, confirm in Copilot Studio:

- Agent is **Published** and opens normally in Test pane.
- **Channels → Web app** is enabled.
- **Microsoft 365 Agents SDK** connection string is available and copied.
- Agent can answer at least one sample prompt for your scenario.
- (If you also build direct Agent API PCFs) event trigger names are configured to match your `context.copilot.executeEvent(...)` event names.

---

## Contributing

Pull requests are welcome. For major changes please open an issue first.

---

## License

MIT
