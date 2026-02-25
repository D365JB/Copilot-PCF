const express = require("express");
const { exec, spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = 3000;
const WORKSPACE = path.resolve(__dirname, "..");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

function run(cmd, cwd) {
  return new Promise((resolve) => {
    exec(cmd, { cwd: cwd || WORKSPACE }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: (stdout || "").trim(),
        stderr: (stderr || "").trim(),
        code: err ? err.code : 0,
      });
    });
  });
}

function streamCommand(res, cmd, args, cwd) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const child = spawn(cmd, args, {
    cwd: cwd || WORKSPACE,
    shell: true,
    env: process.env,
  });

  const send = (line) => res.write(`data: ${JSON.stringify(line)}\n\n`);

  child.stdout.on("data", (d) =>
    d.toString().split("\n").filter(Boolean).forEach(send)
  );
  child.stderr.on("data", (d) =>
    d.toString().split("\n").filter(Boolean).forEach(send)
  );
  child.on("close", (code) => {
    res.write(`data: ${JSON.stringify({ __done__: true, code })}\n\n`);
    res.end();
  });
}

// ──────────────────────────────────────────────
// Step 1 — Prerequisites
// ──────────────────────────────────────────────

app.get("/api/prereqs", async (_req, res) => {
  const checks = await Promise.all([
    run("dotnet --version"),
    run("npm --version"),
    run("pac help"),
  ]);

  res.json({
    dotnet: { ok: checks[0].ok, version: checks[0].stdout.split("\n")[0] },
    npm: { ok: checks[1].ok, version: checks[1].stdout },
    pac: { ok: checks[2].ok, version: checks[2].ok ? "found" : "not found" },
  });
});

// ──────────────────────────────────────────────
// Step 2 — PAC Auth list
// ──────────────────────────────────────────────

app.get("/api/auth-list", async (_req, res) => {
  const result = await run("pac auth list");
  res.json({ ok: result.ok, output: result.stdout || result.stderr });
});

app.post("/api/auth-create", async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: "url required" });
  const result = await run(`pac auth create --url "${url}"`);
  res.json({ ok: result.ok, output: result.stdout || result.stderr });
});

// ──────────────────────────────────────────────
// Step 3 — Build (streamed)
// ──────────────────────────────────────────────

app.get("/api/build/broker", (req, res) => {
  streamCommand(res, "dotnet", [
    "build",
    "DataverseAgentBroker\\src\\Contoso.Copilot.Broker\\Contoso.Copilot.Broker.csproj",
  ]);
});

app.get("/api/build/pcf", (req, res) => {
  streamCommand(res, "npm", ["run", "build"]);
});

// ──────────────────────────────────────────────
// Step 4 — Solution import (streamed)
// ──────────────────────────────────────────────

app.post("/api/import", (req, res) => {
  const { zipPath } = req.body;
  if (!zipPath) {
    res.setHeader("Content-Type", "text/event-stream");
    res.write(`data: ${JSON.stringify("⚠ No zip provided — skipping import.")}\n\n`);
    res.write(`data: ${JSON.stringify({ __done__: true, code: 0 })}\n\n`);
    return res.end();
  }
  streamCommand(res, "pac", [
    "solution",
    "import",
    "--path",
    `"${zipPath}"`,
    "--async",
  ]);
});

// ──────────────────────────────────────────────
// Step 5 — Generate agent config
// ──────────────────────────────────────────────

app.post("/api/generate-config", (req, res) => {
  const { agentKey, scenario, invokeApiName, actionApiName } = req.body;

  const config = {
    agentKey: agentKey || "my-agent-v1",
    scenario: scenario || "FormAssist",
    invokeApiName: invokeApiName || "new_InvokeAgent",
    actionApiName: actionApiName || "new_RunAgentAction",
  };

  const dir = path.join(WORKSPACE, "DataverseAgentBroker", "config");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const filePath = path.join(dir, "agent-config.generated.json");
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2), "utf8");

  res.json({ ok: true, config, filePath });
});

// ──────────────────────────────────────────────
// Step 6 — Checklist data
// ──────────────────────────────────────────────

app.get("/api/checklist", (_req, res) => {
  res.json({
    items: [
      "Register plugin assembly in Plugin Registration Tool (Contoso.Copilot.Broker.dll)",
      "Create Custom API: new_InvokeAgent (Unbound Action) — see REGISTRATION-CHECKLIST.md",
      "Add input params: RecordId, EntityLogicalName, AgentKey, Scenario, Locale, AgentConfigJson",
      "Add output param: ResultJson",
      "Bind plugin step: Contoso.Copilot.Broker.Plugins.InvokeAgentPlugin — stage 30, Sync, Calling User",
      "Create Custom API: new_RunAgentAction (Unbound Action)",
      "Add input params: RecordId, ActionId, ActionPayloadJson, AgentKey",
      "Add output param: ResultJson",
      "Bind plugin step: Contoso.Copilot.Broker.Plugins.RunAgentActionPlugin — stage 30, Sync, Calling User",
      "Set Unsecure Config JSON on both steps (CopilotRuntimeUrl, CopilotScope, AllowedUpdateColumns)",
      "Set Secure Config JSON on both steps (TenantId, ClientId, ClientSecret)",
      "Add CopilotAgentControl PCF to target form",
      "Set AgentConfigJson property value from generated config",
      "Publish form customizations",
    ],
  });
});

// ──────────────────────────────────────────────
// Step 7 — Validate
// ──────────────────────────────────────────────

app.get("/api/validate", async (_req, res) => {
  const checks = [
    { label: "dotnet available", result: await run("dotnet --version") },
    { label: "npm available", result: await run("npm --version") },
    { label: "pac available", result: await run("pac help") },
    {
      label: "Broker DLL built",
      result: {
        ok: fs.existsSync(
          path.join(
            WORKSPACE,
            "DataverseAgentBroker\\src\\Contoso.Copilot.Broker\\bin\\Debug\\net462\\Contoso.Copilot.Broker.dll"
          )
        ),
      },
    },
    {
      label: "PCF bundle built",
      result: {
        ok: fs.existsSync(path.join(WORKSPACE, "out")),
      },
    },
    {
      label: "Agent config generated",
      result: {
        ok: fs.existsSync(
          path.join(WORKSPACE, "DataverseAgentBroker\\config\\agent-config.generated.json")
        ),
      },
    },
  ];

  res.json(
    checks.map((c) => ({ label: c.label, ok: c.result.ok }))
  );
});

app.listen(PORT, () => {
  console.log(`\n  Copilot Studio PCF Setup Wizard`);
  console.log(`  Open: http://localhost:${PORT}\n`);
});
