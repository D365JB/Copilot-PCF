(() => {
  "use strict";

  const STEPS = [
    { id: 1, label: "Welcome" },
    { id: 2, label: "Prerequisites" },
    { id: 3, label: "Clone & Build" },
    { id: 4, label: "Auth & Env" },
    { id: 5, label: "Import" },
    { id: 6, label: "Agent Config" },
    { id: 7, label: "Registration" },
    { id: 8, label: "Form Setup" },
    { id: 9, label: "Validate" },
  ];

  const CHECKLIST = [
    "Register plugin assembly in Plugin Registration Tool (Contoso.Copilot.Broker.dll from bin/Debug/net462/)",
    "Create Custom API: new_InvokeAgent — Unbound Action, Is Private: false",
    "Add input params to new_InvokeAgent: RecordId, EntityLogicalName, AgentKey, Scenario, Locale, AgentConfigJson (all String)",
    "Add output param to new_InvokeAgent: ResultJson (String)",
    "Register plugin step for new_InvokeAgent → class: InvokeAgentPlugin, stage: 30, mode: Sync, run as: Calling User",
    "Set Unsecure Config on new_InvokeAgent step: CopilotRuntimeUrl, AllowedUpdateColumns",
    "Create Custom API: new_RunAgentAction — Unbound Action, Is Private: false",
    "Add input params to new_RunAgentAction: RecordId, ActionId, ActionPayloadJson, AgentKey (all String)",
    "Add output param to new_RunAgentAction: ResultJson (String)",
    "Register plugin step for new_RunAgentAction → class: RunAgentActionPlugin, stage: 30, mode: Sync, run as: Calling User",
    "Set Unsecure Config on new_RunAgentAction step: AllowedUpdateColumns",
    "Secure config is optional for no-auth channel usage",
    "Publish all customizations",
  ];

  const VALIDATION = [
    "node --version returns v18 or higher",
    "dotnet --version returns 6.x or higher",
    "pac auth list shows active profile for target environment",
    "Broker DLL exists at DataverseAgentBroker/src/Contoso.Copilot.Broker/bin/Debug/net462/",
    "PCF out/ folder exists after npm run build",
    "new_InvokeAgent Custom API exists in target environment",
    "new_RunAgentAction Custom API exists in target environment",
    "Both plugin steps are Active in Plugin Registration Tool",
    "Copilot Agent Control appears under Components for a Single line of text field",
    "AgentConfigJson property is set on the control",
    "Clicking Run Copilot Agent returns a summary response",
    "At least one suggested action executes without error",
  ];

  let current = 1;

  const progFill  = document.getElementById("progFill");
  const stepStrip = document.getElementById("stepStrip");
  const stepCtr   = document.getElementById("stepCtr");
  const btnBack   = document.getElementById("btnBack");
  const btnNext   = document.getElementById("btnNext");

  // ── Step strip ──────────────────────────────────────────
  function renderStrip() {
    stepStrip.innerHTML = STEPS.map((s) => {
      const cls  = s.id === current ? "active" : s.id < current ? "done" : "";
      const dot  = s.id < current ? "✓" : s.id;
      return `<div class="sl ${cls}"><div class="sl-dot">${dot}</div>${s.label}</div>`;
    }).join("");

    const pct = ((current - 1) / (STEPS.length - 1)) * 100;
    progFill.style.width = `${pct}%`;
    stepCtr.textContent  = `Step ${current} of ${STEPS.length}`;
    btnBack.disabled     = current === 1;
    btnNext.textContent  = current === STEPS.length ? "Finish ✓" : "Next →";
  }

  function showStep(n) {
    STEPS.forEach((s) => {
      const el = document.getElementById(`s${s.id}`);
      if (el) el.classList.toggle("hidden", s.id !== n);
    });
    renderStrip();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  btnNext.addEventListener("click", () => {
    if (current < STEPS.length) { current++; showStep(current); }
  });
  btnBack.addEventListener("click", () => {
    if (current > 1) { current--; showStep(current); }
  });

  // ── Copy-to-clipboard on cmd-box click ─────────────────
  document.querySelectorAll(".cmd-box").forEach((el) => {
    el.addEventListener("click", () => {
      const text = el.getAttribute("data-copy") || el.textContent;
      navigator.clipboard.writeText(text.trim()).then(() => {
        el.classList.add("copied");
        setTimeout(() => el.classList.remove("copied"), 1800);
      });
    });
  });

  // ── Agent config generator ──────────────────────────────
  document.getElementById("btnGenConfig").addEventListener("click", () => {
    const agentConfig = {
      agentKey:      val("cfgAgentKey")  || "my-agent-v1",
      scenario:      val("cfgScenario")  || "FormAssist",
      invokeApiName: val("cfgInvokeApi") || "new_InvokeAgent",
      actionApiName: val("cfgActionApi") || "new_RunAgentAction",
    };

    const allowedCols = (val("cfgAllowedCols") || "")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => x.length > 0);

    const unsecureConfig = {
      CopilotRuntimeUrl: val("cfgRuntimeUrl") || "",
      AllowedUpdateColumns: allowedCols.length > 0 ? allowedCols : ["description", "new_nextstep", "new_priority"],
    };

    document.getElementById("configPre").textContent = JSON.stringify(agentConfig, null, 2);
    document.getElementById("unsecurePre").textContent = JSON.stringify(unsecureConfig, null, 2);
    document.getElementById("configOut").classList.remove("hidden");
  });

  document.getElementById("btnCopyConfig").addEventListener("click", () => {
    const txt = document.getElementById("configPre").textContent;
    navigator.clipboard.writeText(txt).then(() => {
      const msg = document.getElementById("copiedAgentMsg");
      msg.classList.remove("hidden");
      setTimeout(() => msg.classList.add("hidden"), 1800);
    });
  });

  document.getElementById("btnCopyUnsecure").addEventListener("click", () => {
    const txt = document.getElementById("unsecurePre").textContent;
    navigator.clipboard.writeText(txt).then(() => {
      const msg = document.getElementById("copiedUnsecureMsg");
      msg.classList.remove("hidden");
      setTimeout(() => msg.classList.add("hidden"), 1800);
    });
  });

  // ── Registration checklist ──────────────────────────────
  function buildChecklist(items, containerId, onAllDone) {
    const c = document.getElementById(containerId);
    c.innerHTML = items.map((item, i) => `
      <label class="chk-item" id="${containerId}-${i}">
        <input type="checkbox" onchange="toggleChk('${containerId}',${i},${items.length})"/>
        <span>${item}</span>
      </label>`).join("");

    window[`_${containerId}_done`] = onAllDone;
  }

  window.toggleChk = (cid, i, total) => {
    const el = document.getElementById(`${cid}-${i}`);
    el.classList.toggle("checked", el.querySelector("input").checked);

    const all = Array.from(document.querySelectorAll(`#${cid} .chk-item input`));
    const doneFn = window[`_${cid}_done`];
    if (doneFn) doneFn(all.every((cb) => cb.checked));
  };

  buildChecklist(CHECKLIST, "chkList", () => {});
  buildChecklist(VALIDATION, "valList", (allDone) => {
    document.getElementById("allDone").classList.toggle("hidden", !allDone);
  });

  // ── Init ────────────────────────────────────────────────
  function val(id) { return document.getElementById(id)?.value.trim() || ""; }
  showStep(1);
})();
