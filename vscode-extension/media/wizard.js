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

// ── Theme customization ──────────────────────────────────────
function extractWebColors() {
    const url = document.getElementById('brandUrl').value.trim();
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

function generateConfig() {
    const agentKey    = document.getElementById('agentKey').value.trim();
    const displayName = document.getElementById('displayName').value.trim();
    const scenario    = document.getElementById('scenario').value.trim();
    const invokeApi   = document.getElementById('invokeApiName').value.trim();
    const actionApi   = document.getElementById('actionApiName').value.trim();
    if (!agentKey || !displayName || !scenario) {
        alert('Agent Key, Display Name and Scenario are required.');
        return;
    }
    vscode.postMessage({ command: 'generateConfig', config: { agentKey, displayName, scenario, invokeApiName: invokeApi, actionApiName: actionApi } });
}

function copyConfig() {
    const text = document.getElementById('config-json').value;
    navigator.clipboard.writeText(text).then(() => {
        const el = document.getElementById('copy-ok');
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

        case 'done':
            setRunning('btn-clone', false);
            setRunning('btn-prereqs', false);
            setRunning('btn-build-pcf', false);
            setRunning('btn-build-plugin', false);
            setRunning('btn-apply', false);
            setRunning('btn-connect', false);
            setRunning('btn-push', false);
            setRunning('btn-import', false);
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
            showResult(msg.step, false, msg.msg);
            break;

        case 'configResult': {
            const ta = document.getElementById('config-json');
            ta.value = msg.json;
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
            break;

        case 'webColors': {
            const btn    = document.getElementById('btn-extract');
            const status = document.getElementById('extract-status');
            btn.disabled = false;
            btn.innerHTML = btn.dataset.orig || '&#127756; Extract Colors';
            if (msg.error) {
                status.className = 'extract-status is-error';
                status.textContent = '\u26a0 ' + msg.error;
            } else {
                const colors = msg.colors || [];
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
                    status.className = 'extract-status is-ok';
                    status.textContent = '\u2713 ' + colors.length + ' colors found — select one above.';
                } else {
                    status.className = 'extract-status is-error';
                    status.textContent = '\u26a0 No distinct brand colors found. Try a different page.';
                }
            }
            break;
        }
    }
});

//  Restore state
const saved = vscode.getState();
goTo(saved?.step ?? 0);
