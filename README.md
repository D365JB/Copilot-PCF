# Copilot Studio Agent PCF

A **Power Apps Component Framework (PCF) control** that embeds a Copilot Studio agent as a native chat interface inside any Dynamics 365 model-driven form. The control talks to your agent via **Direct Line** — no server-side plugins, Custom APIs, or middleware required.

---

## How it works

```
Dynamics 365 Model-Driven Form
  └─ PCF Control (CopilotAgentControl)
        └─ Direct Line API (browser → directline.botframework.com)
              └─ Copilot Studio Agent
```

1. The PCF reads `AgentConfigJson` from a form property to get the Direct Line secret.
2. On first user message, the control creates a Direct Line conversation and reuses it for the session.
3. Each message is sent as a Direct Line activity; the control polls for the bot reply.
4. Replies render as formatted chat bubbles with markdown support, adaptive cards, and quick-reply chips.

---

## Project structure

```
CopilotAgentControl/     ← PCF control source (TypeScript + CSS)
  ControlManifest.Input.xml
  index.ts
  styles.css
CopilotStudioPCF.pcfproj ← MSBuild project for PCF
package.json              ← npm dependencies
tsconfig.json             ← TypeScript config
```

---

## Prerequisites

- [Node.js 18+](https://nodejs.org)
- [Power Platform CLI (`pac`)](https://learn.microsoft.com/en-us/power-platform/developer/cli/introduction)
- Git

---

## Quick start

```powershell
# 1 — Clone
git clone https://github.com/D365JB/Copilot-PCF.git
cd Copilot-PCF

# 2 — Install dependencies and build
npm install
npm run build

# 3 — Connect to your Dataverse environment
pac auth create --url https://YOUR-ORG.crm.dynamics.com

# 4 — Deploy the PCF control
pac pcf push --publisher-prefix new
```

Then configure the control on your form — see [SETUP.md](SETUP.md) for the full step-by-step guide.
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
