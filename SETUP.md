# Copilot Studio Agent PCF — Step-by-Step Setup Guide

This guide walks you through deploying the Copilot Studio Agent PCF control onto a Dynamics 365 model-driven form from scratch.

---

## Overview

The PCF control embeds a Copilot Studio agent directly into a D365 form as a chat widget. It communicates with your agent via the **Direct Line API** — all calls happen in the browser, no server-side plugins or Custom APIs needed.

**What you'll need:**
- A Copilot Studio agent with the **Direct Line** channel enabled
- A Dynamics 365 environment with a model-driven app
- Node.js 18+, Power Platform CLI (`pac`), and Git installed locally

---

## Part 1 — Get the Direct Line Secret from Copilot Studio

1. Go to [https://copilotstudio.microsoft.com](https://copilotstudio.microsoft.com)
2. Open your agent (e.g. "Dynamics 365 Field Service MCP Agent")
3. In the left nav, click **Channels**
4. Under channels, find and click **Direct Line** (if not already enabled, enable it)
5. Copy the **Secret** — you'll need this in Part 4

> **Tip:** If you don't see Direct Line, look under **Microsoft 365 Agents SDK** or **Web app** channel. The Direct Line secret is the long token string shown.

---

## Part 2 — Clone, Build, and Deploy the PCF Control

Open a terminal (PowerShell recommended) and run:

```powershell
# Step 1: Clone the repo
git clone https://github.com/D365JB/Copilot-PCF.git
cd Copilot-PCF

# Step 2: Install dependencies
npm install

# Step 3: Build the control
npm run build
```

You should see `webpack compiled successfully` with no errors.

```powershell
# Step 4: Authenticate to your Dataverse environment
pac auth create --url https://YOUR-ORG.crm.dynamics.com
```

Replace `YOUR-ORG` with your actual org name. A browser window will open for authentication.

```powershell
# Step 5: Deploy the PCF control
pac pcf push --publisher-prefix new
```

This uploads the control to your Dataverse environment. You should see "Solution Imported successfully."

> **Note:** If you see a PublishAll timeout, that's ok — the import already succeeded.

---

## Part 3 — Add the Control to a Model-Driven Form

1. Open [https://make.powerapps.com](https://make.powerapps.com) and select your environment
2. Go to **Tables** → find your entity (e.g., Work Order) → **Forms**
3. Open the form you want to add the agent to (e.g., the main Information form)
4. Add or select a **Single line of text** field on the form
   - This is the "host" field — the PCF control replaces its appearance
   - You can use an existing unused text field or create a new one
5. Click the field → in the right panel click **Components**
6. Click **Get more components** → search for **Copilot Agent Control** → **Add**
7. The control should now appear bound to your text field

---

## Part 4 — Configure the Agent

With the PCF component selected on the form:

1. In the right **Properties** panel, find **AgentConfigJson**
2. Enter the following JSON (replace the secret with yours from Part 1):

```json
{"agentKey":"YOUR AGENT NAME","directLineSecret":"YOUR-DIRECT-LINE-SECRET-HERE"}
```

**Example:**
```json
{"agentKey":"Dynamics 365 Field Service MCP Agent","directLineSecret":"EddIl6rt...3LKo"}
```

3. Optionally set **PlaceholderText** to customize the chat input placeholder (default: "Ask a question about this record...")
4. Click **Save and publish** the form

---

## Part 5 — Test It

1. Open a record in your model-driven app (e.g., a Work Order)
2. You should see the chat widget appear with a greeting message
3. Type a question and press Enter
4. The agent should respond within a few seconds (first message may take longer due to cold start)

**Troubleshooting:**
- **"Direct Line secret not configured"**: Check that AgentConfigJson is properly set in the form designer
- **No response / timeout**: The agent may need 30-60 seconds on first message (cold start). Try again.
- **401/403 errors**: The Direct Line secret may have expired. Generate a new one in Copilot Studio → Channels → Direct Line.
- **Chat doesn't appear**: Hard refresh the form (Ctrl+F5). Check browser console (F12) for errors.

---

## Control Properties Reference

| Property | Required | Description |
|----------|----------|-------------|
| **BoundValue** | Yes | Bind to any single-line text field on the form |
| **AgentConfigJson** | Yes | JSON with `agentKey` and `directLineSecret` |
| **PlaceholderText** | No | Custom placeholder for the chat input box |
| **FallbackRecordId** | No | Override record ID when page context is unavailable |

### AgentConfigJson schema

```json
{
  "agentKey": "Display name shown in greeting",
  "directLineSecret": "Secret from Copilot Studio Direct Line channel"
}
```

---

## Switching to a Different Agent

To point the control at a different Copilot Studio agent:

1. Get the new agent's Direct Line secret (Part 1)
2. Open the form designer
3. Update the **AgentConfigJson** property with the new `agentKey` and `directLineSecret`
4. Save and publish — no code changes needed

---

## How It Was Built — Architecture

### The Approach

The PCF control is a TypeScript component that:
1. Renders a chat UI (message thread, text input, send button)
2. Creates a **Direct Line conversation** with your Copilot Studio agent on first user message
3. Sends user messages as Direct Line activities
4. Polls for bot replies using a watermark to track new messages
5. Renders bot responses with markdown formatting (headers, bold, lists, code)

### Key Design Decisions

- **Direct Line from the browser**: The control calls the Direct Line API directly from the PCF (client-side). This eliminates the need for any server-side middleware, Dataverse plugins, or Custom APIs. It's simpler, faster, and has no cold-start issues on the plugin side.

- **Conversation persistence**: A single Direct Line conversation is created once per form session and reused for all messages. A watermark tracks which messages have been read, preventing duplicate or stale responses.

- **Local greeting**: On form load, the control displays a greeting message locally without calling the backend. This makes the form feel instant.

- **Markdown rendering**: Bot responses often contain markdown. The control has a built-in markdown-to-HTML renderer (headers, bold, italic, code, lists, horizontal rules) with XSS protection via HTML escaping.

- **Adaptive Cards**: The control includes a subset renderer for Adaptive Cards (TextBlock, FactSet, Image, Container, ColumnSet, actions).

### File Breakdown

| File | Purpose |
|------|---------|
| `CopilotAgentControl/index.ts` | Main control — lifecycle, Direct Line calls, DOM rendering, markdown parser |
| `CopilotAgentControl/styles.css` | Fluent-inspired chat UI styles |
| `CopilotAgentControl/ControlManifest.Input.xml` | PCF manifest — declares properties and capabilities |
| `CopilotStudioPCF.pcfproj` | MSBuild project for PCF tooling |

### Copilot Prompts Used to Build This

Below are the key prompts (paraphrased) used with GitHub Copilot to build and iterate on this solution:

1. **Initial PCF scaffold:**
   > "Create a PCF control that embeds a Copilot Studio agent as a chat widget on a D365 model-driven form. It should have a message thread, text input, and send button."

2. **Markdown rendering:**
   > "The bot responses contain markdown (##, **, -, etc). Add a markdown-to-HTML renderer so responses render as formatted HTML instead of raw text."

3. **Direct Line integration:**
   > "Rewrite the PCF to call Direct Line directly from the browser instead of going through a Dataverse Custom API. Use the Direct Line secret from AgentConfigJson to create a conversation, send activities, and poll for replies."

4. **Conversation persistence:**
   > "The bot keeps returning the same answer. Make sure the conversation ID and watermark are persisted across messages so each reply is fresh."

5. **Cleanup and documentation:**
   > "Clean up the folder structure, remove everything not needed, and create step-by-step instructions for the team."
