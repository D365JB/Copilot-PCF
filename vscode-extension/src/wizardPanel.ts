import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as https from 'https';
import * as http from 'http';
import { spawnStream, getWorkspaceRoot, saveGeneratedConfig } from './runner';

interface WebviewMessage {
    command: string;
    [key: string]: unknown;
}

export class WizardPanel {
    public static currentPanel: WizardPanel | undefined;
    private readonly _panel: vscode.WebviewPanel;
    private _context: vscode.ExtensionContext;
    private _disposables: vscode.Disposable[] = [];

    public static createOrShow(context: vscode.ExtensionContext): void {
        const column = vscode.window.activeTextEditor
            ? vscode.ViewColumn.Beside
            : vscode.ViewColumn.One;

        if (WizardPanel.currentPanel) {
            WizardPanel.currentPanel._panel.reveal(column);
            return;
        }
        const panel = vscode.window.createWebviewPanel(
            'copilotPCFWizard',
            '⚡ Copilot PCF Setup',
            column,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [
                    vscode.Uri.file(path.join(context.extensionPath, 'media'))
                ]
            }
        );
        WizardPanel.currentPanel = new WizardPanel(panel, context);
    }

    public static postMessage(msg: object): void {
        WizardPanel.currentPanel?._panel.webview.postMessage(msg);
    }

    private constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext) {
        this._panel = panel;
        this._context = context;
        this._panel.webview.html = this._getHtml(context);
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
        this._panel.webview.onDidReceiveMessage(
            (message: WebviewMessage) => void this._handleMessage(message),
            null,
            this._disposables
        );
    }

    /** Emit a message to the webview */
    private _emit(type: string, payload: object = {}): void {
        this._panel.webview.postMessage({ type, ...payload });
    }

    private async _handleMessage(message: WebviewMessage): Promise<void> {
        switch (message.command) {

            // ── 0. Get the Files (git clone) ──────────────────────────
            case 'getFiles': {
                const repoUrl      = message.repoUrl as string;
                const targetFolder = message.targetFolder as string;
                this._emit('clearLog', { step: 'getfiles' });
                this._emit('log', { step: 'getfiles', text: `Cloning ${repoUrl}...`, cls: 'hdr' });
                this._emit('log', { step: 'getfiles', text: 'This may take 30-60 seconds depending on your internet speed.', cls: '' });

                const r = await spawnStream(
                    'git', ['clone', repoUrl, 'Copilot-PCF'], targetFolder,
                    (l, isErr) => this._emit('log', { step: 'getfiles', text: l, cls: isErr ? 'err' : '' })
                );

                if (r.success) {
                    const clonedPath = path.join(targetFolder, 'Copilot-PCF');
                    this._emit('done', { step: 'getfiles', msg: 'Files downloaded! Opening the project in VS Code...' });
                    // Open the cloned folder as the workspace — VS Code will reload
                    setTimeout(() => {
                        vscode.commands.executeCommand(
                            'vscode.openFolder',
                            vscode.Uri.file(clonedPath),
                            false   // false = replace current window
                        );
                    }, 1800);
                } else {
                    this._emit('fail', { step: 'getfiles', msg: 'Clone failed. Check that git is installed and the URL is correct.' });
                }
                break;
            }

            // ── 0b. Browse for folder ────────────────────────────────
            case 'browseFolder': {
                const uri = await vscode.window.showOpenDialog({
                    title: 'Choose where to save the project',
                    canSelectFolders: true,
                    canSelectFiles: false,
                    canSelectMany: false,
                    openLabel: 'Select Folder'
                });
                if (uri && uri.length > 0) {
                    this._emit('folderChosen', { folder: uri[0].fsPath });
                }
                break;
            }

            // ── 0c. Open existing folder ─────────────────────────────
            case 'openExistingFolder': {
                const uri = await vscode.window.showOpenDialog({
                    title: 'Open the Copilot-PCF project folder',
                    canSelectFolders: true,
                    canSelectFiles: false,
                    canSelectMany: false,
                    openLabel: 'Open Project'
                });
                if (uri && uri.length > 0) {
                    vscode.commands.executeCommand('vscode.openFolder', uri[0], false);
                }
                break;
            }

            // ── 1. Check Prerequisites ───────────────────────────────
            case 'checkPrereqs': {
                const checks = [
                    { label: 'Git',           cmd: 'git',    args: ['--version'], install: 'https://git-scm.com' },
                    { label: 'Node.js / npm', cmd: 'node',   args: ['--version'], install: 'https://nodejs.org' },
                    { label: 'dotnet SDK',    cmd: 'dotnet', args: ['--version'], install: 'https://dotnet.microsoft.com/download' },
                    { label: 'pac CLI',       cmd: 'pac',    args: ['--version'], install: 'https://aka.ms/pac' },
                ];
                this._emit('clearLog', { step: 'prereqs' });
                this._emit('log', { step: 'prereqs', text: 'Checking prerequisites...', cls: 'hdr' });

                let allOk = true;
                for (const c of checks) {
                    const r = await spawnStream(c.cmd, c.args, process.cwd() ?? '.', () => {/* silent */});
                    if (r.success) {
                        const ver = r.output.split('\n')[0].trim();
                        this._emit('log', { step: 'prereqs', text: `✅  ${c.label}  —  ${ver}`, cls: 'ok' });
                    } else {
                        this._emit('log', { step: 'prereqs', text: `❌  ${c.label}  —  NOT FOUND   👉 ${c.install}`, cls: 'err' });
                        allOk = false;
                    }
                }
                if (allOk) {
                    this._emit('done', { step: 'prereqs', msg: 'All prerequisites found! You\'re ready to build.' });
                } else {
                    this._emit('fail', { step: 'prereqs', msg: 'Some tools are missing. Install them then click Check Again.' });
                }
                break;
            }

            // ── 2. Build PCF ─────────────────────────────────────────
            case 'buildPcf': {
                let root: string;
                try { root = getWorkspaceRoot(); } catch (e: unknown) {
                    this._emit('fail', { step: 'build-pcf', msg: (e as Error).message }); return;
                }
                const controlDir = path.join(root, 'CopilotAgentControl');
                this._emit('clearLog', { step: 'build-pcf' });
                this._emit('log', { step: 'build-pcf', text: 'Installing npm packages...', cls: 'hdr' });
                const install = await spawnStream('npm', ['install'], controlDir,
                    (l, isErr) => this._emit('log', { step: 'build-pcf', text: l, cls: isErr ? 'err' : '' }));
                if (!install.success) {
                    this._emit('fail', { step: 'build-pcf', msg: 'npm install failed.' }); return;
                }
                this._emit('log', { step: 'build-pcf', text: 'Building PCF control...', cls: 'hdr' });
                const build = await spawnStream('npm', ['run', 'build'], controlDir,
                    (l, isErr) => this._emit('log', { step: 'build-pcf', text: l, cls: isErr ? 'err' : '' }));
                if (build.success) {
                    this._emit('done', { step: 'build-pcf', msg: 'PCF control built! Ready to deploy.' });
                } else {
                    this._emit('fail', { step: 'build-pcf', msg: 'Build failed. Check output above.' });
                }
                break;
            }

            // ── 3. Build Plugin ──────────────────────────────────────
            case 'buildPlugin': {
                let root: string;
                try { root = getWorkspaceRoot(); } catch (e: unknown) {
                    this._emit('fail', { step: 'build-plugin', msg: (e as Error).message }); return;
                }
                const projDir = path.join(root, 'DataverseAgentBroker', 'src', 'Contoso.Copilot.Broker');
                this._emit('clearLog', { step: 'build-plugin' });
                this._emit('log', { step: 'build-plugin', text: 'Building Dataverse plugin...', cls: 'hdr' });
                const r = await spawnStream('dotnet', ['build'], projDir,
                    (l, isErr) => this._emit('log', { step: 'build-plugin', text: l, cls: isErr ? 'err' : '' }));
                if (r.success) {
                    this._emit('done', { step: 'build-plugin', msg: 'Plugin built successfully!' });
                } else {
                    this._emit('fail', { step: 'build-plugin', msg: 'dotnet build failed. Check output above.' });
                }
                break;
            }

            // ── 4. Apply Theme (Customize step) ──────────────────────
            case 'applyTheme': {
                let root: string;
                try { root = getWorkspaceRoot(); } catch (e: unknown) {
                    this._emit('fail', { step: 'customize', msg: (e as Error).message }); return;
                }
                const accent = message.accent as string;
                const radius = message.radius as string;
                const dark1  = darkenHex(accent, 18);
                const dark2  = darkenHex(accent, 38);

                const cssPath = path.join(root, 'CopilotAgentControl', 'styles.css');
                try {
                    let css = fs.readFileSync(cssPath, 'utf8');
                    const rootBlock =
                        `:root {\n    --pcf-accent: ${accent};\n    --pcf-accent-dark1: ${dark1};\n    --pcf-accent-dark2: ${dark2};\n    --pcf-radius: ${radius};\n}`;
                    css = css.replace(/:root\s*\{[^}]*\}/, rootBlock);
                    fs.writeFileSync(cssPath, css, 'utf8');
                } catch (e: unknown) {
                    this._emit('fail', { step: 'customize', msg: `Could not update styles.css: ${(e as Error).message}` });
                    return;
                }

                const controlDir = path.join(root, 'CopilotAgentControl');
                this._emit('clearLog', { step: 'customize' });
                this._emit('log', { step: 'customize', text: `🎨  Accent: ${accent}  ·  Radius: ${radius}`, cls: 'hdr' });
                this._emit('log', { step: 'customize', text: 'Building...', cls: '' });

                const build = await spawnStream('npm', ['run', 'build'], controlDir,
                    (l, isErr) => this._emit('log', { step: 'customize', text: l, cls: isErr ? 'err' : '' }));
                if (!build.success) {
                    this._emit('fail', { step: 'customize', msg: 'Build failed after applying theme.' }); return;
                }

                this._emit('log', { step: 'customize', text: 'Pushing to Dynamics 365...', cls: 'hdr' });
                const push = await spawnStream(
                    'pac', ['pcf', 'push', '--publisher-prefix', 'new'], controlDir,
                    (l, isErr) => this._emit('log', { step: 'customize', text: l, cls: isErr ? 'err' : '' })
                );
                if (push.success) {
                    this._emit('done', { step: 'customize', msg: '🎨  Theme applied and pushed to Dynamics 365!' });
                } else {
                    this._emit('fail', { step: 'customize', msg: 'Push failed. Make sure you connected in the Connect step.' });
                }
                break;
            }

            // ── 5. Connect to D365 ───────────────────────────────────
            case 'connectD365': {
                const url = message.url as string;
                if (!url || !url.startsWith('https://')) {
                    this._emit('fail', { step: 'connect', msg: 'Enter a valid URL starting with https://' });
                    return;
                }
                await this._context.workspaceState.update('copilotPCF.envUrl', url);
                this._emit('clearLog', { step: 'connect' });
                this._emit('log', { step: 'connect', text: `Connecting to ${url}...`, cls: 'hdr' });
                this._emit('log', { step: 'connect', text: 'A browser window will open — sign in with your Dynamics 365 account.', cls: '' });
                const r = await spawnStream('pac', ['auth', 'create', '--url', url], process.cwd() ?? '.',
                    (l, isErr) => this._emit('log', { step: 'connect', text: l, cls: isErr ? 'err' : '' }));
                if (r.success) {
                    this._emit('done', { step: 'connect', msg: `Connected to ${url}` });
                } else {
                    this._emit('fail', { step: 'connect', msg: 'Connection failed. Make sure pac CLI is installed.' });
                }
                break;
            }

            // ── 5a. Push PCF ─────────────────────────────────────────
            case 'pushControl': {
                let root: string;
                try { root = getWorkspaceRoot(); } catch (e: unknown) {
                    this._emit('fail', { step: 'deploy', msg: (e as Error).message }); return;
                }
                const controlDir = path.join(root, 'CopilotAgentControl');
                this._emit('clearLog', { step: 'deploy' });
                this._emit('log', { step: 'deploy', text: 'Pushing PCF control to Dynamics 365...', cls: 'hdr' });
                this._emit('log', { step: 'deploy', text: 'This may take 1–2 minutes. Please wait...', cls: '' });
                const r = await spawnStream('pac', ['pcf', 'push', '--publisher-prefix', 'new'], controlDir,
                    (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' }));
                if (r.success) {
                    this._emit('done', { step: 'deploy', msg: 'PCF control is live in Dynamics 365!' });
                } else {
                    this._emit('fail', { step: 'deploy', msg: 'Push failed. Make sure you connected in Step 3.' });
                }
                break;
            }

            // ── 5b. Import Solution ──────────────────────────────────
            case 'importSolution': {
                const zipUri = await vscode.window.showOpenDialog({
                    title: 'Select Solution ZIP to Import',
                    filters: { 'Solution ZIP': ['zip'] },
                    canSelectMany: false
                });
                if (!zipUri || zipUri.length === 0) { return; }
                const zipPath = zipUri[0].fsPath;
                this._emit('clearLog', { step: 'deploy' });
                this._emit('log', { step: 'deploy', text: `Importing ${path.basename(zipPath)}...`, cls: 'hdr' });
                const r = await spawnStream(
                    'pac', ['solution', 'import', '--path', zipPath, '--activate-plugins', '--force-overwrite'],
                    path.dirname(zipPath),
                    (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' })
                );
                if (r.success) {
                    this._emit('done', { step: 'deploy', msg: 'Solution imported into Dynamics 365!' });
                } else {
                    this._emit('fail', { step: 'deploy', msg: 'Import failed. Check output above.' });
                }
                break;
            }

            // ── 6. Generate Config ───────────────────────────────────
            case 'generateConfig': {
                const cfg = message.config as Record<string, string>;
                const json = JSON.stringify({
                    agentKey:      cfg.agentKey,
                    displayName:   cfg.displayName,
                    scenario:      cfg.scenario,
                    invokeApiName: cfg.invokeApiName || 'new_InvokeAgent',
                    actionApiName: cfg.actionApiName || 'new_RunAgentAction'
                }, null, 2);
                let saved = false;
                try {
                    saveGeneratedConfig(getWorkspaceRoot(), json);
                    saved = true;
                } catch { /* no workspace */ }
                this._panel.webview.postMessage({ type: 'configResult', json, saved });
                break;
            }

            // ── Misc ─────────────────────────────────────────────────
            case 'extractWebColors': {
                const siteUrl = message.url as string;
                if (!siteUrl || !siteUrl.startsWith('http')) {
                    this._emit('webColors', { error: 'Please enter a valid URL starting with http:// or https://' });
                    break;
                }
                try {
                    const html = await fetchUrl(siteUrl);
                    const colors = extractBrandColors(html);
                    this._emit('webColors', { colors });
                } catch (err) {
                    const m = err instanceof Error ? err.message : String(err);
                    this._emit('webColors', { error: `Could not reach the page: ${m}` });
                }
                break;
            }

            // ── Misc ─────────────────────────────────────────────────
            case 'openExternal':
                vscode.env.openExternal(vscode.Uri.parse(message.url as string));
                break;
            case 'openDocs':
                vscode.env.openExternal(vscode.Uri.parse('https://nice-hill-0e448960f.4.azurestaticapps.net'));
                break;
            case 'navigateTo':
                // webview requests step change — just let webview handle it
                break;
        }
    }

    private _getHtml(context: vscode.ExtensionContext): string {
        const htmlPath   = path.join(context.extensionPath, 'media', 'wizard.html');
        const webview    = this._panel.webview;
        const cssUri     = webview.asWebviewUri(
            vscode.Uri.file(path.join(context.extensionPath, 'media', 'wizard.css'))
        );
        const jsUri      = webview.asWebviewUri(
            vscode.Uri.file(path.join(context.extensionPath, 'media', 'wizard.js'))
        );
        const nonce      = getNonce();
        const cspSource  = webview.cspSource;
        return fs.readFileSync(htmlPath, 'utf8')
            .replace('{{CSS_URI}}',    cssUri.toString())
            .replace('{{JS_URI}}',     jsUri.toString())
            .replace(/\{\{NONCE\}\}/g, nonce)
            .replace(/\{\{CSP_SOURCE\}\}/g, cspSource);
    }

    public dispose(): void {
        WizardPanel.currentPanel = undefined;
        this._panel.dispose();
        while (this._disposables.length) { this._disposables.pop()?.dispose(); }
    }
}

function getNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

// ─── Website color extraction ────────────────────────────────────────────────

function fetchUrl(url: string, redirects = 5): Promise<string> {
    return new Promise((resolve, reject) => {
        const lib = url.startsWith('https') ? https : http;
        const req = lib.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CopilotPCF/1.0)' } }, (res) => {
            // Follow redirects
            if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
                res.resume();
                fetchUrl(res.headers.location, redirects - 1).then(resolve).catch(reject);
                return;
            }
            if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
                reject(new Error(`HTTP ${res.statusCode}`));
                return;
            }
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8', 0, 500_000)));
            res.on('error', reject);
        });
        req.setTimeout(12_000, () => { req.destroy(); reject(new Error('Request timed out after 12 s.')); });
        req.on('error', reject);
    });
}

function extractBrandColors(html: string): string[] {
    // Only look inside <style> blocks and style="..." attributes to avoid noise from image data etc.
    const styleBlocks: string[] = [];
    const blockRe = /<style[^>]*>([\s\S]*?)<\/style>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(html)) !== null) { styleBlocks.push(m[1]); }
    const inlineRe = /style\s*=\s*"([^"]{0,400})"/gi;
    while ((m = inlineRe.exec(html)) !== null) { styleBlocks.push(m[1]); }

    const source = styleBlocks.join(' ');
    const freq: Record<string, number> = {};
    const hexRe = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
    while ((m = hexRe.exec(source)) !== null) {
        let hex = m[1].toLowerCase();
        if (hex.length === 3) { hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2]; }
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        if (r > 218 && g > 218 && b > 218) { continue; } // near-white
        if (r < 35  && g < 35  && b < 35)  { continue; } // near-black
        if (Math.max(r, g, b) - Math.min(r, g, b) < 28) { continue; } // grey
        const key = '#' + hex;
        freq[key] = (freq[key] ?? 0) + 1;
    }

    return Object.entries(freq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([color]) => color);
}

/** Darken a #rrggbb hex colour by `amount` (0-255 per channel) */
function darkenHex(hex: string, amount: number): string {
    const n = parseInt(hex.replace('#', ''), 16);
    const r = Math.max(0, (n >> 16) - amount);
    const g = Math.max(0, ((n >> 8) & 0xff) - amount);
    const b = Math.max(0, (n & 0xff) - amount);
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

