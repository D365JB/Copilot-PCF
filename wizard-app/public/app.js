(() => {
  "use strict";

  const STEPS = [
    { id: 1, label: "Welcome" },
    { id: 2, label: "Prerequisites" },
    { id: 3, label: "Auth & Env" },
    { id: 4, label: "Build" },
    { id: 5, label: "Import" },
    { id: 6, label: "Agent Config" },
    { id: 7, label: "Registration" },
    { id: 8, label: "Validate" },
  ];

  let currentStep = 1;

  // ── DOM refs ────────────────────────────────────────────────────────
  const progressFill = document.getElementById("progressFill");
  const stepLabels   = document.getElementById("stepLabels");
  const stepCounter  = document.getElementById("stepCounter");
  const btnBack      = document.getElementById("btnBack");
  const btnNext      = document.getElementById("btnNext");

  // ── Render step labels ──────────────────────────────────────────────
  function renderLabels() {
    stepLabels.innerHTML = STEPS.map((s) => {
      const cls =
        s.id === currentStep ? "active" : s.id < currentStep ? "done" : "";
      const dot = s.id < currentStep ? "✓" : s.id;
      return `<div class="step-label ${cls}">
        <div class="step-label-dot">${dot}</div>${s.label}
      </div>`;
    }).join("");

    progressFill.style.width = `${((currentStep - 1) / (STEPS.length - 1)) * 100}%`;
    stepCounter.textContent = `Step ${currentStep} of ${STEPS.length}`;
    btnBack.disabled = currentStep === 1;
    btnNext.textContent = currentStep === STEPS.length ? "Finish" : "Next →";
  }

  // ── Show/hide panels ────────────────────────────────────────────────
  function showStep(n) {
    STEPS.forEach((s) => {
      const el = document.getElementById(`step-${s.id}`);
      el.classList.toggle("hidden", s.id !== n);
    });
    renderLabels();
    if (n === 7) loadChecklist();
  }

  // ── Navigation ──────────────────────────────────────────────────────
  btnNext.addEventListener("click", () => {
    if (currentStep < STEPS.length) {
      currentStep++;
      showStep(currentStep);
    } else {
      window.close();
    }
  });

  btnBack.addEventListener("click", () => {
    if (currentStep > 1) {
      currentStep--;
      showStep(currentStep);
    }
  });

  // ── Utilities ───────────────────────────────────────────────────────
  function showEl(el) { el?.classList.remove("hidden"); }
  function hideEl(el) { el?.classList.add("hidden"); }

  function setTerminal(el, text) {
    showEl(el);
    el.textContent = text;
    el.scrollTop = el.scrollHeight;
  }

  function appendTerminal(el, text) {
    showEl(el);
    el.textContent += text + "\n";
    el.scrollTop = el.scrollHeight;
  }

  function streamSSE(url, outputEl, onDone) {
    outputEl.textContent = "";
    showEl(outputEl);
    const es = new EventSource(url);
    es.onmessage = (e) => {
      let payload;
      try { payload = JSON.parse(e.data); } catch { payload = e.data; }
      if (payload && payload.__done__) {
        es.close();
        onDone && onDone(payload.code);
      } else {
        const line = typeof payload === "string" ? payload : JSON.stringify(payload);
        appendTerminal(outputEl, line);
      }
    };
    es.onerror = () => {
      appendTerminal(outputEl, "\n[connection error]");
      es.close();
    };
    return es;
  }

  async function postJSON(url, body) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return r.json();
  }

  // ── Step 2: Prerequisites ───────────────────────────────────────────
  document.getElementById("btnCheckPrereqs").addEventListener("click", async () => {
    const el = document.getElementById("prereqResults");
    el.textContent = "Checking…";
    showEl(el);

    const data = await fetch("/api/prereqs").then((r) => r.json());
    const items = [
      { label: "dotnet", ...data.dotnet },
      { label: "npm",    ...data.npm },
      { label: "pac CLI",...data.pac },
    ];

    el.innerHTML = items
      .map((i) => {
        const badge = i.ok ? "✅" : "❌";
        const detail = i.ok ? (i.version || "found") : "NOT FOUND — install required";
        return `<div class="check-row"><span class="check-badge">${badge}</span><strong>${i.label}</strong> — ${detail}</div>`;
      })
      .join("");
  });

  // ── Step 3: Auth ────────────────────────────────────────────────────
  document.getElementById("btnListAuth").addEventListener("click", async () => {
    const out = document.getElementById("authListOutput");
    const data = await fetch("/api/auth-list").then((r) => r.json());
    setTerminal(out, data.output || "(no output)");
  });

  document.getElementById("btnCreateAuth").addEventListener("click", async () => {
    const url = document.getElementById("envUrl").value.trim();
    const out = document.getElementById("authCreateOutput");
    if (!url) {
      setTerminal(out, "Please enter an environment URL first.");
      return;
    }

    setTerminal(out, "Connecting…");
    const data = await postJSON("/api/auth-create", { url });
    setTerminal(out, data.output || (data.ok ? "Connected." : "Failed."));
  });

  // ── Step 4: Build ───────────────────────────────────────────────────
  const buildOutput = document.getElementById("buildOutput");

  document.getElementById("btnBuildBroker").addEventListener("click", () => {
    appendTerminal(buildOutput, "── Building broker plugin ──");
    streamSSE("/api/build/broker", buildOutput, (code) => {
      appendTerminal(buildOutput, code === 0 ? "\n✅ Broker build succeeded." : `\n❌ Build failed (exit ${code}).`);
    });
  });

  document.getElementById("btnBuildPcf").addEventListener("click", () => {
    appendTerminal(buildOutput, "── Building PCF control ──");
    streamSSE("/api/build/pcf", buildOutput, (code) => {
      appendTerminal(buildOutput, code === 0 ? "\n✅ PCF build succeeded." : `\n❌ Build failed (exit ${code}).`);
    });
  });

  // ── Step 5: Import ──────────────────────────────────────────────────
  const importOutput = document.getElementById("importOutput");

  document.getElementById("btnImport").addEventListener("click", () => {
    const zip = document.getElementById("solutionZip").value.trim();
    importOutput.textContent = "";
    const es = new EventSource("/api/import");

    // We can't send body via EventSource; use fetch-stream approach
    es.close();

    fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ zipPath: zip }),
    }).then((r) => {
      const reader = r.body.getReader();
      showEl(importOutput);

      function pump() {
        reader.read().then(({ done, value }) => {
          if (done) return;
          const text = new TextDecoder().decode(value);
          text.split("\n").forEach((line) => {
            if (line.startsWith("data: ")) {
              let payload;
              try { payload = JSON.parse(line.slice(6)); } catch { payload = line.slice(6); }
              if (payload && payload.__done__ !== undefined) {
                appendTerminal(importOutput, payload.code === 0 ? "\n✅ Done." : `\n❌ Failed (exit ${payload.code}).`);
              } else if (typeof payload === "string") {
                appendTerminal(importOutput, payload);
              }
            }
          });
          pump();
        });
      }
      pump();
    });
  });

  document.getElementById("btnSkipImport").addEventListener("click", () => {
    importOutput.textContent = "";
    showEl(importOutput);
    appendTerminal(importOutput, "Import skipped. Continuing…");
    currentStep++;
    showStep(currentStep);
  });

  // ── Step 6: Agent Config ─────────────────────────────────────────────
  document.getElementById("btnGenerateConfig").addEventListener("click", async () => {
    const out   = document.getElementById("configOutput");
    const codeEl = document.getElementById("configJson");
    const info   = document.getElementById("configInstruction");

    const data = await postJSON("/api/generate-config", {
      agentKey:      document.getElementById("agentKey").value.trim() || "my-agent-v1",
      scenario:      document.getElementById("scenario").value.trim() || "FormAssist",
      invokeApiName: document.getElementById("invokeApiName").value.trim(),
      actionApiName: document.getElementById("actionApiName").value.trim(),
    });

    if (data.ok) {
      out.innerHTML = `<div class="check-row"><span class="check-badge">✅</span>Config saved to <code>${data.filePath}</code></div>`;
      showEl(out);
      codeEl.textContent = JSON.stringify(data.config, null, 2);
      showEl(codeEl);
      showEl(info);
    } else {
      out.textContent = "Failed to generate config.";
      showEl(out);
    }
  });

  // ── Step 7: Checklist ───────────────────────────────────────────────
  async function loadChecklist() {
    const container = document.getElementById("checklistItems");
    if (container.children.length > 0) return;

    const data = await fetch("/api/checklist").then((r) => r.json());
    container.innerHTML = data.items
      .map((item, i) => `
        <label class="checklist-item" id="cl-${i}">
          <input type="checkbox" onchange="toggleCheck(${i})" />
          <span>${item}</span>
        </label>`)
      .join("");
  }

  window.toggleCheck = (i) => {
    const el = document.getElementById(`cl-${i}`);
    el.classList.toggle("checked", el.querySelector("input").checked);
  };

  // ── Step 8: Validate ────────────────────────────────────────────────
  document.getElementById("btnValidate").addEventListener("click", async () => {
    const out   = document.getElementById("validateResults");
    const done  = document.getElementById("validateDone");
    out.textContent = "Validating…";
    showEl(out);
    hideEl(done);

    const items = await fetch("/api/validate").then((r) => r.json());
    const allOk = items.every((i) => i.ok);

    out.innerHTML = items
      .map((i) => {
        const badge = i.ok ? "✅" : "❌";
        return `<div class="check-row"><span class="check-badge">${badge}</span>${i.label}</div>`;
      })
      .join("");

    if (allOk) showEl(done);
  });

  // ── Init ────────────────────────────────────────────────────────────
  showStep(1);
})();
