/* global acquireVsCodeApi */
const vscode = acquireVsCodeApi();
const STEPS = 9;
let cur = 0;
let pcfBuilt = false;
let pluginBuilt = false;
let cloneChoice = 'git';
let themeAccent = '#0078d4';
let themeRadius = '2px';

//  Navigation
function goTo(step) {
    document.querySelectorAll('.step').forEach((s,i) => s.classList.toggle('active', i === step));
    document.querySelectorAll('.nav-item').forEach((n,i) => {
        n.classList.toggle('active', i === step);
        if (i < step) n.classList.add('done');
    });
    cur = step;
    document.getElementById('prog').style.width = ((step / (STEPS-1)) * 100) + '%';
    vscode.setState({ step });
    // Auto-run on arriving at prereqs
    if (step === 2) setTimeout(runPrereqs, 200);
}

//  Sidebar clicks
document.querySelectorAll('.nav-item').forEach(el => {
    el.addEventListener('click', () => goTo(parseInt(el.dataset.step)));
});
document.getElementById('openDocs').addEventListener('click', e => {
    e.preventDefault(); vscode.postMessage({ command: 'openDocs' });
});

//  open external URL
function openUrl(url) { vscode.postMessage({ command: 'openExternal', url }); }

//  Deploy tab switch
function switchDeploy(btn, panel) {
    document.querySelectorAll('.option-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('deploy-push').classList.toggle('hidden', panel !== 'push');
    document.getElementById('deploy-solution').classList.toggle('hidden', panel !== 'solution');
}

//  Get-the-files choice cards
function selectChoice(c) {
    cloneChoice = c;
    document.getElementById('choice-git').classList.toggle('active', c === 'git');
    document.getElementById('choice-already').classList.toggle('active', c === 'already');
    document.getElementById('panel-git').classList.toggle('hidden', c !== 'git');
    document.getElementById('panel-already').classList.toggle('hidden', c !== 'already');
}

function browseFolder() {
    vscode.postMessage({ command: 'browseFolder' });
}

function openExistingFolder() {
    vscode.postMessage({ command: 'openExistingFolder' });
}

function openExistingClone(folder) {
    vscode.postMessage({ command: 'openExistingClone', folder });
}

function browseSolutionZip() {
    vscode.postMessage({ command: 'browseSolutionZip' });
}

// ── Theme customization ──────────────────────────────────────
function extractWebColors() {
    const input = document.getElementById('brandUrl');
    let url = input.value.trim();
    if (url && !/^https?:\/\//i.test(url)) {
        url = 'https://' + url;
        input.value = url;
    }
    if (!url) return;
    const btn    = document.getElementById('btn-extract');
    const status = document.getElementById('extract-status');
    btn.disabled = true;
    btn.dataset.orig = btn.innerHTML;
    btn.innerHTML = '<span class="spinner"></span>Extracting…';
    status.className = 'extract-status is-loading';
    status.textContent = 'Fetching brand colors…';
    vscode.postMessage({ command: 'extractWebColors', url });
}
function pickSwatch(el) {
    document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
    el.classList.add('active');
    themeAccent = el.dataset.color;
    document.getElementById('swatch-name').textContent = el.dataset.name;
    updatePreview();
}

function pickShape(el) {
    document.querySelectorAll('.shape-btn').forEach(s => s.classList.remove('active'));
    el.classList.add('active');
    themeRadius = el.dataset.radius;
    updatePreview();
}

function updatePreview() {
    const p = document.getElementById('pcf-preview');
    if (!p) return;
    p.style.setProperty('--prev-accent', themeAccent);
    p.style.setProperty('--prev-radius', themeRadius);
}

function getFallbackColorsForUrl(url) {
    try {
        const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
        if (host.includes('microsoft.com')) return ['#0078D4', '#50E6FF', '#5C2D91', '#107C10', '#FFB900', '#D83B01'];
        if (host.includes('github.com')) return ['#24292F', '#2DA44E', '#0969DA', '#8250DF', '#1F2328', '#57606A'];
        if (host.includes('google.com')) return ['#4285F4', '#EA4335', '#FBBC05', '#34A853', '#1A73E8', '#5F6368'];
        if (host.includes('amazon.com')) return ['#232F3E', '#FF9900', '#146EB4', '#37475A', '#F3A847', '#111111'];

        return ['#0078D4', '#5C2D91', '#107C10', '#CA5010', '#038387', '#4F52B2'];
    } catch {
        return ['#0078D4', '#5C2D91', '#107C10', '#CA5010', '#038387', '#4F52B2'];
    }
}

function renderColorSwatches(colors) {
    const grid = document.getElementById('swatch-grid');
    grid.innerHTML = '';
    colors.forEach((color, i) => {
        const sw = document.createElement('button');
        sw.className = 'swatch';
        sw.dataset.color = color;
        sw.dataset.name = 'Brand ' + (i + 1);
        sw.style.background = color;
        sw.title = color;
        sw.onclick = function() { pickSwatch(this); };
        grid.appendChild(sw);
    });
    if (colors.length > 0) {
        pickSwatch(grid.querySelector('.swatch'));
    }
}

function applyTheme() {
    clearLog('customize');
    setRunning('btn-apply', true);
    vscode.postMessage({ command: 'applyTheme', accent: themeAccent, radius: themeRadius });
}

function runClone() {
    const url    = document.getElementById('repoUrl').value.trim();
    const folder = document.getElementById('cloneFolder').value.trim();
    if (!url)    { showResult('getfiles', false, 'Please enter the repository URL.'); return; }
    if (!folder) { showResult('getfiles', false, 'Please choose a folder first using Browse.'); return; }
    clearLog('getfiles');
    setRunning('btn-clone', true);
    vscode.postMessage({ command: 'getFiles', repoUrl: url, targetFolder: folder });
}

//  Log helpers
function getLog(step)    { return document.getElementById('log-' + step); }
function getResult(step) { return document.getElementById('result-' + step); }

function clearLog(step) {
    const l = getLog(step), r = getResult(step);
    if (l) { l.innerHTML = ''; l.classList.remove('hidden'); }
    if (r) { r.classList.add('hidden'); r.className = 'result-box hidden'; }
}

function appendLog(step, text, cls) {
    const l = getLog(step);
    if (!l) return;
    l.classList.remove('hidden');
    const div = document.createElement('div');
    div.className = 'log-line' + (cls ? ' ' + cls : '');
    div.textContent = text;
    l.appendChild(div);
    l.scrollTop = l.scrollHeight;
}

function showResult(step, success, msg) {
    const r = getResult(step);
    if (!r) return;
    r.className = 'result-box ' + (success ? 'success' : 'failure');
    r.innerHTML = '<span class="icon">' + (success ? '' : '') + '</span><span>' + msg + '</span>';
    r.classList.remove('hidden');
}

function setRunning(btnId, running) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.disabled = running;
    if (running) {
        btn.dataset.orig = btn.textContent;
        btn.innerHTML = '<span class="spinner"></span>Running';
    } else {
        btn.innerHTML = btn.dataset.orig || 'Run';
    }
}

function showNext(id) {
    const btn = document.getElementById(id);
    if (btn) btn.classList.remove('hidden');
}

//  Command runners
function runPrereqs() {
    clearLog('prereqs');
    setRunning('btn-prereqs', true);
    vscode.postMessage({ command: 'checkPrereqs' });
}

function runBuildPcf() {
    clearLog('build-pcf');
    setRunning('btn-build-pcf', true);
    vscode.postMessage({ command: 'buildPcf' });
}

function runBuildPlugin() {
    clearLog('build-plugin');
    setRunning('btn-build-plugin', true);
    vscode.postMessage({ command: 'buildPlugin' });
}

function runConnect() {
    const url = document.getElementById('envUrl').value.trim();
    if (!url) {
        showResult('connect', false, 'Please enter your environment URL first.');
        return;
    }
    clearLog('connect');
    setRunning('btn-connect', true);
    vscode.postMessage({ command: 'connectD365', url });
}

function runPush() {
    clearLog('deploy');
    setRunning('btn-push', true);
    vscode.postMessage({ command: 'pushControl' });
}

function runImport() {
    clearLog('deploy');
    setRunning('btn-import', true);
    vscode.postMessage({ command: 'importSolution' });
}

function runFullSetup() {
    const url = document.getElementById('envUrl').value.trim();
    const solutionZip = document.getElementById('solutionZipPath').value.trim();
    if (!url) {
        showResult('deploy', false, 'Enter your environment URL in Step 5 before running full install.');
        return;
    }
    if (!solutionZip) {
        showResult('deploy', false, 'Choose a managed solution ZIP first.');
        return;
    }
    clearLog('deploy');
    setRunning('btn-full-install', true);
    vscode.postMessage({ command: 'runFullSetup', url, solutionZip });
}

function runVerifyRegistration() {
    clearLog('deploy');
    setRunning('btn-verify-reg', true);
    vscode.postMessage({ command: 'verifyRegistration' });
}

function runAutoFixRegistration() {
    clearLog('deploy');
    setRunning('btn-autofix-reg', true);
    vscode.postMessage({ command: 'autoFixRegistration' });
}

function runOneClickInstall() {
    clearLog('deploy');
    setRunning('btn-oneclick-install', true);
    vscode.postMessage({ command: 'oneClickInstall' });
}

function generateConfig() {
    const agentKey    = document.getElementById('agentKey').value.trim();
    const displayName = document.getElementById('displayName').value.trim();
    const scenario    = document.getElementById('scenario').value.trim();
    const invokeApi   = document.getElementById('invokeApiName').value.trim();
    const actionApi   = document.getElementById('actionApiName').value.trim();
    const runtimeUrl  = document.getElementById('runtimeUrl').value.trim();
    const allowedColumns = document.getElementById('allowedColumns').value.trim();
    if (!agentKey || !displayName || !scenario) {
        alert('Agent Key, Display Name and Scenario are required.');
        return;
    }
    if (!runtimeUrl) {
        alert('Copilot Runtime URL is required. Paste the Copilot Studio channel connection string.');
        return;
    }
    vscode.postMessage({
        command: 'generateConfig',
        config: {
            agentKey,
            displayName,
            scenario,
            invokeApiName: invokeApi,
            actionApiName: actionApi,
            runtimeUrl,
            allowedColumns
        }
    });
}

function copyText(textareaId, confirmId) {
    const text = document.getElementById(textareaId).value;
    navigator.clipboard.writeText(text).then(() => {
        const el = document.getElementById(confirmId);
        el.classList.remove('hidden');
        setTimeout(() => el.classList.add('hidden'), 2000);
    });
}

//  Messages from extension
window.addEventListener('message', ({ data: msg }) => {
    switch (msg.type) {

        case 'clearLog':
            clearLog(msg.step);
            break;

        case 'log':
            appendLog(msg.step, msg.text, msg.cls || '');
            break;

        case 'folderChosen':
            document.getElementById('cloneFolder').value = msg.folder;
            break;

        case 'solutionZipChosen':
            document.getElementById('solutionZipPath').value = msg.path;
            break;

        case 'cloneFolderExists': {
            setRunning('btn-clone', false);
            const r = getResult('getfiles');
            if (r) {
                r.className = 'result-box failure';
                r.innerHTML =
                    '<span class="icon">&#9888;</span>' +
                    '<span><strong>Folder already exists:</strong> ' + msg.folder + '<br>' +
                    'The <code>Copilot-PCF</code> folder is already there. ' +
                    'Open it, or choose a different parent folder above.' +
                    '</span>' +
                    '<button class="btn-ghost" style="margin-top:10px" ' +
                    'onclick="openExistingClone(\'' + msg.folder.replace(/\\/g, '\\\\') + '\')">' +
                    '&#128194; Open Existing Folder</button>';
                r.classList.remove('hidden');
            }
            break;
        }

        case 'done':
            setRunning('btn-clone', false);
            setRunning('btn-prereqs', false);
            setRunning('btn-build-pcf', false);
            setRunning('btn-build-plugin', false);
            setRunning('btn-apply', false);
            setRunning('btn-connect', false);
            setRunning('btn-push', false);
            setRunning('btn-import', false);
            setRunning('btn-full-install', false);
            setRunning('btn-verify-reg', false);
            setRunning('btn-autofix-reg', false);
            setRunning('btn-oneclick-install', false);
            showResult(msg.step, true, msg.msg);
            if (msg.step === 'getfiles')     { showNext('next-getfiles');  setTimeout(() => goTo(1), 1600); }
            if (msg.step === 'prereqs')      { showNext('next-prereqs');   setTimeout(() => goTo(3), 1400); }
            if (msg.step === 'build-pcf')    { pcfBuilt = true; runBuildPlugin(); }
            if (msg.step === 'build-plugin') { showNext('next-build');     setTimeout(() => goTo(4), 1400); }
            if (msg.step === 'customize')    { /* result shown; user clicks Next */ }
            if (msg.step === 'connect')      { showNext('next-connect');   setTimeout(() => goTo(6), 1400); }
            if (msg.step === 'deploy')       { showNext('next-deploy');    setTimeout(() => goTo(7), 1400); }
            break;

        case 'fail':
            setRunning('btn-clone', false);
            setRunning('btn-prereqs', false);
            setRunning('btn-build-pcf', false);
            setRunning('btn-build-plugin', false);
            setRunning('btn-apply', false);
            setRunning('btn-connect', false);
            setRunning('btn-push', false);
            setRunning('btn-import', false);
            setRunning('btn-full-install', false);
            setRunning('btn-verify-reg', false);
            setRunning('btn-autofix-reg', false);
            setRunning('btn-oneclick-install', false);
            showResult(msg.step, false, msg.msg);
            break;

        case 'configResult': {
            const ta = document.getElementById('config-json');
            ta.value = msg.agentConfigJson || msg.json || '';
            const unsecureTa = document.getElementById('plugin-unsecure-json');
            if (unsecureTa) { unsecureTa.value = msg.pluginUnsecureJson || ''; }
            document.getElementById('config-result').classList.remove('hidden');
            if (msg.saved) {
                const el = document.getElementById('save-ok');
                el.classList.remove('hidden');
                setTimeout(() => el.classList.add('hidden'), 3500);
            }
            showNext('next-config');
            setTimeout(() => goTo(8), 1200);
            break;
        }

        case 'navigateTo':
            if (msg.step === 'config') goTo(7);
            else if (typeof msg.step === 'number') goTo(msg.step);
            break;

        case 'oneClickSummary': {
            const panel = document.getElementById('oneclick-summary');
            const badge = document.getElementById('oneclick-badge');
            const detail = document.getElementById('oneclick-detail');
            const checks = document.getElementById('oneclick-checks');
            if (panel && badge && detail && checks) {
                panel.classList.remove('hidden');
                badge.className = 'result-box ' + (msg.success ? 'success' : 'failure');
                badge.innerHTML = (msg.success ? '✅ Installation Summary: Passed' : '❌ Installation Summary: Needs Attention');
                detail.textContent = msg.detail || '';
                checks.innerHTML = '';
                (msg.checks || []).forEach(c => {
                    const li = document.createElement('li');
                    li.textContent = (c.ok ? '✅ ' : '❌ ') + c.label;
                    checks.appendChild(li);
                });
            }
            setTimeout(() => goTo(8), 300);
            break;
        }

        case 'webColors': {
            const btn    = document.getElementById('btn-extract');
            const status = document.getElementById('extract-status');
            btn.disabled = false;
            btn.innerHTML = btn.dataset.orig || '&#127756; Extract Colors';
            if (msg.error) {
                const currentUrl = document.getElementById('brandUrl').value.trim();
                const fallbackColors = getFallbackColorsForUrl(currentUrl);
                if (fallbackColors.length > 0) {
                    renderColorSwatches(fallbackColors);
                    status.className = 'extract-status is-warn';
                    status.textContent = '\u26a0 Site blocked extraction (' + msg.error + '). Applied fallback brand palette.';
                } else {
                    status.className = 'extract-status is-error';
                    status.textContent = '\u26a0 ' + msg.error;
                }
            } else {
                const colors = msg.colors || [];
                renderColorSwatches(colors);
                if (colors.length > 0) {
                    if (msg.warning) {
                        status.className = 'extract-status is-warn';
                        status.textContent = '\u26a0 ' + msg.warning;
                    } else {
                        status.className = 'extract-status is-ok';
                        status.textContent = '\u2713 ' + colors.length + ' colors found — select one above.';
                    }
                } else {
                    status.className = 'extract-status is-error';
                    status.textContent = '\u26a0 No distinct brand colors found. Try a different page.';
                }
            }
            break;
        }
    }
});

//  Restore state — prefer saved step, then initial step injected by extension, then 0
const saved = vscode.getState();
goTo(saved?.step ?? window.__initialStep ?? 0);
updatePreview();
