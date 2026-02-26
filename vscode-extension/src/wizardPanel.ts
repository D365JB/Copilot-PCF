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

    public static createOrShow(context: vscode.ExtensionContext, initialStep = 0): void {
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
        WizardPanel.currentPanel = new WizardPanel(panel, context, initialStep);
    }

    public static postMessage(msg: object): void {
        WizardPanel.currentPanel?._panel.webview.postMessage(msg);
    }

    private constructor(panel: vscode.WebviewPanel, context: vscode.ExtensionContext, initialStep = 0) {
        this._panel = panel;
        this._context = context;
        this._panel.webview.html = this._getHtml(context, initialStep);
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
                const clonedPath   = path.join(targetFolder, 'Copilot-PCF');

                // ── Pre-check: folder already exists ────────────────
                if (fs.existsSync(clonedPath)) {
                    this._emit('cloneFolderExists', { folder: clonedPath });
                    break;
                }

                this._emit('clearLog', { step: 'getfiles' });
                this._emit('log', { step: 'getfiles', text: `Cloning ${repoUrl}...`, cls: 'hdr' });
                this._emit('log', { step: 'getfiles', text: 'This may take 30-60 seconds depending on your internet speed.', cls: '' });

                const r = await spawnStream(
                    'git', ['clone', repoUrl, 'Copilot-PCF'], targetFolder,
                    (l, isErr) => this._emit('log', { step: 'getfiles', text: l, cls: isErr ? 'err' : '' })
                );

                if (r.success) {
                    this._emit('done', { step: 'getfiles', msg: 'Files downloaded! Opening the project in VS Code...' });
                    // Write a sentinel file into the cloned repo so the extension
                    // can reopen the wizard after the window reloads — globalState
                    // is not guaranteed to flush before the extension host is torn down.
                    const sentinelPath = path.join(clonedPath, '.copilot-pcf-wizard');
                    fs.writeFileSync(sentinelPath, '1', 'utf8');
                    // Open the cloned folder as the workspace — VS Code will reload
                    setTimeout(() => {
                        vscode.commands.executeCommand(
                            'vscode.openFolder',
                            vscode.Uri.file(clonedPath),
                            false   // false = replace current window
                        );
                    }, 1800);
                } else if (r.output.includes('already exists')) {
                    // git reported the folder mid-clone — treat same as pre-check
                    this._emit('cloneFolderExists', { folder: clonedPath });
                } else {
                    this._emit('fail', { step: 'getfiles', msg: 'Clone failed. Check that git is installed and the URL is correct.' });
                }
                break;
            }

            // ── 0c. Open existing clone folder ───────────────────────
            case 'openExistingClone': {
                const folderToOpen = message.folder as string;
                const sentinelPath = path.join(folderToOpen, '.copilot-pcf-wizard');
                fs.writeFileSync(sentinelPath, '1', 'utf8');
                vscode.commands.executeCommand(
                    'vscode.openFolder',
                    vscode.Uri.file(folderToOpen),
                    false
                );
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

            // ── 0d. Browse for managed solution zip ──────────────────
            case 'browseSolutionZip': {
                const uri = await vscode.window.showOpenDialog({
                    title: 'Select managed solution ZIP',
                    filters: { 'Solution ZIP': ['zip'] },
                    canSelectMany: false
                });
                if (uri && uri.length > 0) {
                    this._emit('solutionZipChosen', { path: uri[0].fsPath });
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
                    this._emit('done', { step: 'build-plugin', msg: 'Plugin built successfully (local DLL only). Deploy plugin via Solution Import in Step 6, Option B.' });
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
                const pcfProjPath = path.join(root, 'CopilotStudioPCF.pcfproj');
                this._emit('clearLog', { step: 'customize' });
                this._emit('log', { step: 'customize', text: `🎨  Accent: ${accent}  ·  Radius: ${radius}`, cls: 'hdr' });
                this._emit('log', { step: 'customize', text: 'Building...', cls: '' });

                const build = await spawnStream('npm', ['run', 'build'], controlDir,
                    (l, isErr) => this._emit('log', { step: 'customize', text: l, cls: isErr ? 'err' : '' }));
                if (!build.success) {
                    this._emit('fail', { step: 'customize', msg: 'Build failed after applying theme.' }); return;
                }

                if (!fs.existsSync(pcfProjPath)) {
                    this._emit('fail', { step: 'customize', msg: `Cannot find CopilotStudioPCF.pcfproj at ${pcfProjPath}. Open the repo root folder before deploying.` });
                    return;
                }

                this._emit('log', { step: 'customize', text: 'Current pac environment:', cls: 'hdr' });
                await spawnStream(
                    'pac', ['auth', 'who'], root,
                    (l, isErr) => this._emit('log', { step: 'customize', text: l, cls: isErr ? 'err' : '' })
                );

                this._emit('log', { step: 'customize', text: 'Pushing to Dynamics 365...', cls: 'hdr' });
                const push = await spawnStream(
                    'pac', ['pcf', 'push', '--publisher-prefix', 'new'], root,
                    (l, isErr) => this._emit('log', { step: 'customize', text: l, cls: isErr ? 'err' : '' })
                );
                if (push.success) {
                    this._emit('done', { step: 'customize', msg: '🎨  Theme applied and PCF pushed to Dynamics 365. In form designer, add/select a Single line of text field, then set its component to Copilot Agent Control.' });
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
                const pcfProjPath = path.join(root, 'CopilotStudioPCF.pcfproj');
                if (!fs.existsSync(pcfProjPath)) {
                    this._emit('fail', { step: 'deploy', msg: `Cannot find CopilotStudioPCF.pcfproj at ${pcfProjPath}. Open the repo root folder before running Quick Push.` });
                    return;
                }
                this._emit('clearLog', { step: 'deploy' });
                this._emit('log', { step: 'deploy', text: 'Pushing PCF control to Dynamics 365...', cls: 'hdr' });
                this._emit('log', { step: 'deploy', text: 'This may take 1–2 minutes. Please wait...', cls: '' });

                this._emit('log', { step: 'deploy', text: 'Current pac environment:', cls: 'hdr' });
                await spawnStream(
                    'pac', ['auth', 'who'], root,
                    (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' })
                );

                const r = await spawnStream('pac', ['pcf', 'push', '--publisher-prefix', 'new'], root,
                    (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' }));
                if (r.success) {
                    const verify = await this._verifyInvokeAgentSetup(root, 'deploy');
                    if (verify.ok) {
                        this._emit('done', { step: 'deploy', msg: 'PCF control is live in Dynamics 365. Add/select a Single line of text field in form designer, then switch its component to Copilot Agent Control. InvokeAgent broker setup is verified.' });
                    } else {
                        this._emit('done', { step: 'deploy', msg: `PCF control is live in Dynamics 365. Broker setup is not complete: ${verify.summary}. Use Option B (Full Install) or complete REGISTRATION-CHECKLIST.md.` });
                    }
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
                    let root: string;
                    try { root = getWorkspaceRoot(); } catch { root = process.cwd() ?? '.'; }
                    const verify = await this._verifyInvokeAgentSetup(root, 'deploy');
                    if (verify.ok) {
                        this._emit('done', { step: 'deploy', msg: 'Solution imported into Dynamics 365. InvokeAgent broker setup is verified. In form designer, add/select a Single line of text field and choose Copilot Agent Control as the field component.' });
                    } else {
                        this._emit('done', { step: 'deploy', msg: `Solution imported, but broker setup is incomplete: ${verify.summary}. Run Verify InvokeAgent Setup and complete any missing registration items.` });
                    }
                } else {
                    this._emit('fail', { step: 'deploy', msg: 'Import failed. Check output above.' });
                }
                break;
            }

            // ── 5c. Full setup (scripted build + import) ─────────────
            case 'runFullSetup': {
                const url = message.url as string;
                const solutionZip = message.solutionZip as string;
                if (!url || !url.startsWith('https://')) {
                    this._emit('fail', { step: 'deploy', msg: 'Enter a valid https:// environment URL in Step 5 first.' });
                    return;
                }
                if (!solutionZip || !fs.existsSync(solutionZip)) {
                    this._emit('fail', { step: 'deploy', msg: 'Selected solution ZIP was not found. Browse and select it again.' });
                    return;
                }

                let root: string;
                try { root = getWorkspaceRoot(); } catch (e: unknown) {
                    this._emit('fail', { step: 'deploy', msg: (e as Error).message }); return;
                }

                const scriptPath = path.join(root, 'scripts', 'setup-wizard.ps1');
                if (!fs.existsSync(scriptPath)) {
                    this._emit('fail', { step: 'deploy', msg: `Setup script not found: ${scriptPath}` });
                    return;
                }

                this._emit('clearLog', { step: 'deploy' });
                this._emit('log', { step: 'deploy', text: 'Running full setup script (build + import)...', cls: 'hdr' });
                this._emit('log', { step: 'deploy', text: `Environment: ${url}`, cls: '' });
                this._emit('log', { step: 'deploy', text: `Solution ZIP: ${solutionZip}`, cls: '' });

                const r = await spawnStream(
                    'powershell',
                    ['-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Auto', '-EnvironmentUrl', url, '-SolutionZip', solutionZip],
                    root,
                    (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' })
                );

                if (r.success) {
                    const verify = await this._verifyInvokeAgentSetup(root, 'deploy');
                    if (verify.ok) {
                        this._emit('done', { step: 'deploy', msg: 'Full setup completed and InvokeAgent broker setup is verified. Add/select a Single line of text field and assign Copilot Agent Control as its component.' });
                    } else {
                        this._emit('done', { step: 'deploy', msg: `Full setup completed, but broker setup is incomplete: ${verify.summary}. Review REGISTRATION-CHECKLIST.md.` });
                    }
                } else {
                    this._emit('fail', { step: 'deploy', msg: 'Full setup failed. Review the log above for the first error.' });
                }
                break;
            }

            // ── 5d. Verify InvokeAgent registration ────────────────
            case 'verifyRegistration': {
                let root: string;
                try { root = getWorkspaceRoot(); } catch { root = process.cwd() ?? '.'; }
                this._emit('clearLog', { step: 'deploy' });
                const verify = await this._verifyInvokeAgentSetup(root, 'deploy');
                if (verify.ok) {
                    this._emit('done', { step: 'deploy', msg: 'InvokeAgent setup is complete: Custom APIs and plugin steps are present.' });
                } else {
                    this._emit('fail', { step: 'deploy', msg: `InvokeAgent setup is incomplete: ${verify.summary}` });
                }
                break;
            }

            // ── 5e. Auto-fix registration ─────────────────────────
            case 'autoFixRegistration': {
                let root: string;
                try { root = getWorkspaceRoot(); } catch { root = process.cwd() ?? '.'; }
                this._emit('clearLog', { step: 'deploy' });

                const initial = await this._verifyInvokeAgentSetup(root, 'deploy');
                if (initial.ok) {
                    this._emit('done', { step: 'deploy', msg: 'InvokeAgent setup is already complete. No action needed.' });
                    break;
                }

                this._emit('log', { step: 'deploy', text: `Auto-fix starting: ${initial.summary}`, cls: 'hdr' });
                const solutionZip = await this._resolveManagedSolutionZip(root, 'deploy');
                if (!solutionZip) {
                    this._emit('fail', { step: 'deploy', msg: 'Could not find or download a managed solution ZIP for auto-fix. Use Option B and select your managed solution file.' });
                    break;
                }

                const imported = await this._importManagedSolution(root, 'deploy', solutionZip);

                if (!imported) {
                    this._emit('fail', { step: 'deploy', msg: 'Auto-fix import failed. Check log output and retry Option B manually if needed.' });
                    break;
                }

                const after = await this._verifyInvokeAgentSetup(root, 'deploy');
                if (after.ok) {
                    this._emit('done', { step: 'deploy', msg: 'Auto-fix complete: required Custom APIs and plugin steps are now present.' });
                } else {
                    this._emit('fail', { step: 'deploy', msg: `Auto-fix import ran, but setup is still incomplete: ${after.summary}` });
                }
                break;
            }

            // ── 5f. One-click install + verify ───────────────────
            case 'oneClickInstall': {
                let root: string;
                try { root = getWorkspaceRoot(); } catch (e: unknown) {
                    this._emit('fail', { step: 'deploy', msg: (e as Error).message });
                    break;
                }
                this._emit('clearLog', { step: 'deploy' });
                this._emit('log', { step: 'deploy', text: 'Starting one-click install + verify...', cls: 'hdr' });

                const stageStatus = {
                    connected: false,
                    pluginBuilt: false,
                    pcfBuilt: false,
                    solutionImported: false,
                    registrationVerified: false
                };

                const connected = await this._ensurePacConnection(root, 'deploy');
                if (!connected) {
                    this._emitOneClickSummary(false, stageStatus, 'Could not connect to Dataverse. Complete Step 5 and retry.');
                    this._emit('fail', { step: 'deploy', msg: 'Could not connect to Dataverse. Complete Step 5 (Connect) and retry One-Click.' });
                    break;
                }
                stageStatus.connected = true;

                const pluginDir = path.join(root, 'DataverseAgentBroker', 'src', 'Contoso.Copilot.Broker');
                this._emit('log', { step: 'deploy', text: 'Building Dataverse plugin...', cls: 'hdr' });
                const pluginBuild = await spawnStream(
                    'dotnet', ['build'], pluginDir,
                    (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' })
                );
                if (!pluginBuild.success) {
                    this._emitOneClickSummary(false, stageStatus, 'Dataverse plugin build failed.');
                    this._emit('fail', { step: 'deploy', msg: 'Plugin build failed during one-click install.' });
                    break;
                }
                stageStatus.pluginBuilt = true;

                const controlDir = path.join(root, 'CopilotAgentControl');
                this._emit('log', { step: 'deploy', text: 'Building PCF control...', cls: 'hdr' });
                const pcfBuild = await spawnStream(
                    'npm', ['run', 'build'], controlDir,
                    (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' })
                );
                if (!pcfBuild.success) {
                    this._emitOneClickSummary(false, stageStatus, 'PCF control build failed.');
                    this._emit('fail', { step: 'deploy', msg: 'PCF build failed during one-click install.' });
                    break;
                }
                stageStatus.pcfBuilt = true;

                let solutionZip = await this._resolveManagedSolutionZip(root, 'deploy');
                if (solutionZip) {
                    const imported = await this._importManagedSolution(root, 'deploy', solutionZip);
                    if (!imported) {
                        this._emitOneClickSummary(false, stageStatus, 'Managed solution import failed.');
                        this._emit('fail', { step: 'deploy', msg: 'Managed solution import failed during one-click install.' });
                        break;
                    }
                    stageStatus.solutionImported = true;
                } else {
                    this._emit('log', { step: 'deploy', text: 'No managed solution ZIP found. Falling back to PCF Quick Push.', cls: 'err' });
                    const push = await spawnStream(
                        'pac', ['pcf', 'push', '--publisher-prefix', 'new'], root,
                        (l, isErr) => this._emit('log', { step: 'deploy', text: l, cls: isErr ? 'err' : '' })
                    );
                    if (!push.success) {
                        this._emitOneClickSummary(false, stageStatus, 'PCF quick push failed and no managed solution was available.');
                        this._emit('fail', { step: 'deploy', msg: 'PCF quick push failed during one-click install.' });
                        break;
                    }
                }

                let verify = await this._verifyInvokeAgentSetup(root, 'deploy');
                if (!verify.ok) {
                    this._emit('log', { step: 'deploy', text: `Initial verification failed: ${verify.summary}`, cls: 'err' });
                    this._emit('log', { step: 'deploy', text: 'Attempting auto-fix import...', cls: 'hdr' });
                    solutionZip = await this._resolveManagedSolutionZip(root, 'deploy');
                    if (solutionZip) {
                        const repaired = await this._importManagedSolution(root, 'deploy', solutionZip);
                        if (repaired) {
                            stageStatus.solutionImported = true;
                            verify = await this._verifyInvokeAgentSetup(root, 'deploy');
                        }
                    }
                }

                if (verify.ok) {
                    stageStatus.registrationVerified = true;
                    this._emitOneClickSummary(true, stageStatus, 'Everything completed successfully. You can now add the control to a form.');
                    this._emit('done', { step: 'deploy', msg: 'One-click install complete. APIs, plugin steps, and PCF are ready. In form designer, assign Copilot Agent Control to a Single line of text field.' });
                } else {
                    this._emitOneClickSummary(false, stageStatus, `Setup is incomplete: ${verify.summary}`);
                    this._emit('fail', { step: 'deploy', msg: `One-click install finished but setup is still incomplete: ${verify.summary}` });
                }
                break;
            }

            // ── 6. Generate Config ───────────────────────────────────
            case 'generateConfig': {
                const cfg = message.config as Record<string, string>;
                const agentConfigJson = JSON.stringify({
                    agentKey:      cfg.agentKey,
                    displayName:   cfg.displayName,
                    scenario:      cfg.scenario,
                    invokeApiName: cfg.invokeApiName || 'new_InvokeAgent',
                    actionApiName: cfg.actionApiName || 'new_RunAgentAction'
                }, null, 2);

                const allowedColumns = (cfg.allowedColumns || '')
                    .split(',')
                    .map(x => x.trim())
                    .filter(x => x.length > 0);

                const pluginUnsecureJson = JSON.stringify({
                    CopilotRuntimeUrl: cfg.runtimeUrl || '',
                    AllowedUpdateColumns: allowedColumns.length > 0
                        ? allowedColumns
                        : ['description', 'new_nextstep', 'new_priority']
                }, null, 2);

                let saved = false;
                try {
                    const root = getWorkspaceRoot();
                    saveGeneratedConfig(root, agentConfigJson);
                    const outDir = path.join(root, 'DataverseAgentBroker', 'config');
                    if (!fs.existsSync(outDir)) { fs.mkdirSync(outDir, { recursive: true }); }
                    fs.writeFileSync(path.join(outDir, 'plugin-unsecure.generated.json'), pluginUnsecureJson, 'utf8');
                    saved = true;
                } catch { /* no workspace */ }
                this._panel.webview.postMessage({
                    type: 'configResult',
                    agentConfigJson,
                    pluginUnsecureJson,
                    saved
                });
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
                    if (colors.length > 0) {
                        this._emit('webColors', { colors });
                    } else {
                        const fallback = getFallbackBrandColors(siteUrl);
                        if (fallback) {
                            this._emit('webColors', {
                                colors: fallback,
                                warning: 'Could not detect enough colors from page styles. Applied a fallback brand palette for this domain.'
                            });
                        } else {
                            this._emit('webColors', { error: 'No distinct brand colors found. Try a specific brand/about page, or pick colors manually.' });
                        }
                    }
                } catch (err) {
                    const m = err instanceof Error ? err.message : String(err);
                    const fallback = getFallbackBrandColors(siteUrl);
                    if (fallback) {
                        this._emit('webColors', {
                            colors: fallback,
                            warning: `Website fetch failed (${m}). Applied a fallback brand palette for this domain.`
                        });
                    } else {
                        this._emit('webColors', { error: `Could not reach the page: ${m}` });
                    }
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

    private _getHtml(context: vscode.ExtensionContext, initialStep = 0): string {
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
            .replace('{{CSS_URI}}',      cssUri.toString())
            .replace('{{JS_URI}}',       jsUri.toString())
            .replace(/\{\{NONCE\}\}/g,   nonce)
            .replace(/\{\{CSP_SOURCE\}\}/g, cspSource)
            .replace('{{INITIAL_STEP}}', String(initialStep));
    }

    public dispose(): void {
        WizardPanel.currentPanel = undefined;
        this._panel.dispose();
        while (this._disposables.length) { this._disposables.pop()?.dispose(); }
    }

    private async _runFetchXml(root: string, step: string, xml: string): Promise<string> {
        const tmpDir = path.join(root, '.tmp');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }
        const tmpFile = path.join(tmpDir, `copilot-pcf-fetch-${Date.now()}-${Math.floor(Math.random() * 10000)}.xml`);
        fs.writeFileSync(tmpFile, xml, 'utf8');
        try {
            const result = await spawnStream(
                'pac',
                ['org', 'fetch', '--xmlFile', tmpFile],
                root,
                (l, isErr) => this._emit('log', { step, text: l, cls: isErr ? 'err' : '' })
            );
            return result.output || '';
        } finally {
            try { fs.unlinkSync(tmpFile); } catch { /* ignore temp cleanup errors */ }
        }
    }

    private _findLocalManagedZip(root: string): string | null {
        const candidates = [
            path.join(root, 'ManagedSolution.zip'),
            path.join(root, 'managed-solution.zip'),
            path.join(root, 'solution', 'ManagedSolution.zip'),
            path.join(root, 'solutions', 'ManagedSolution.zip'),
            path.join(root, 'artifacts', 'ManagedSolution.zip'),
            path.join(root, 'DataverseAgentBroker', 'solution', 'ManagedSolution.zip')
        ];
        for (const candidate of candidates) {
            if (fs.existsSync(candidate)) {
                return candidate;
            }
        }
        return null;
    }

    private async _fetchJson(url: string): Promise<unknown> {
        return new Promise((resolve, reject) => {
            const req = https.get(url, {
                headers: {
                    'User-Agent': 'copilot-agent-pcf-setup',
                    'Accept': 'application/vnd.github+json'
                }
            }, (res) => {
                if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    res.resume();
                    this._fetchJson(res.headers.location).then(resolve).catch(reject);
                    return;
                }
                if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
                    res.resume();
                    reject(new Error(`HTTP ${res.statusCode ?? 'unknown'}`));
                    return;
                }
                const chunks: Buffer[] = [];
                res.on('data', (d: Buffer) => chunks.push(d));
                res.on('end', () => {
                    try {
                        const text = Buffer.concat(chunks).toString('utf8');
                        resolve(JSON.parse(text));
                    } catch (e) {
                        reject(e);
                    }
                });
                res.on('error', reject);
            });
            req.on('error', reject);
            req.setTimeout(15000, () => req.destroy(new Error('Request timed out')));
        });
    }

    private async _downloadFile(url: string, destination: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const start = (nextUrl: string) => {
                https.get(nextUrl, {
                    headers: {
                        'User-Agent': 'copilot-agent-pcf-setup',
                        'Accept': 'application/octet-stream'
                    }
                }, (res) => {
                    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                        res.resume();
                        start(res.headers.location);
                        return;
                    }
                    if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
                        res.resume();
                        reject(new Error(`Download failed: HTTP ${res.statusCode ?? 'unknown'}`));
                        return;
                    }
                    const stream = fs.createWriteStream(destination);
                    res.pipe(stream);
                    stream.on('finish', () => {
                        stream.close();
                        resolve();
                    });
                    stream.on('error', reject);
                    res.on('error', reject);
                }).on('error', reject);
            };
            start(url);
        });
    }

    private async _resolveManagedSolutionZip(root: string, step: string): Promise<string | null> {
        const local = this._findLocalManagedZip(root);
        if (local) {
            this._emit('log', { step, text: `Found local managed solution: ${local}`, cls: 'ok' });
            return local;
        }

        this._emit('log', { step, text: 'No local managed solution ZIP found. Attempting download from latest GitHub release...', cls: '' });
        try {
            const release = await this._fetchJson('https://api.github.com/repos/D365JB/Copilot-PCF/releases/latest') as {
                assets?: Array<{ name?: string; browser_download_url?: string }>;
            };
            const assets = release.assets ?? [];
            const chosen = assets.find(a => {
                const n = (a.name ?? '').toLowerCase();
                return n.endsWith('.zip') && (n.includes('managed') || n.includes('solution'));
            }) ?? assets.find(a => (a.name ?? '').toLowerCase().endsWith('.zip'));

            if (!chosen?.browser_download_url || !chosen.name) {
                this._emit('log', { step, text: 'Latest release does not contain a solution ZIP asset.', cls: 'err' });
                return null;
            }

            const tmpDir = path.join(root, '.tmp');
            if (!fs.existsSync(tmpDir)) {
                fs.mkdirSync(tmpDir, { recursive: true });
            }
            const outPath = path.join(tmpDir, chosen.name);
            this._emit('log', { step, text: `Downloading ${chosen.name}...`, cls: '' });
            await this._downloadFile(chosen.browser_download_url, outPath);
            this._emit('log', { step, text: `Downloaded managed solution: ${outPath}`, cls: 'ok' });
            return outPath;
        } catch (e) {
            const m = e instanceof Error ? e.message : String(e);
            this._emit('log', { step, text: `Release download failed: ${m}`, cls: 'err' });
            return null;
        }
    }

    private async _verifyInvokeAgentSetup(root: string, step: string): Promise<{ ok: boolean; summary: string }> {
        this._emit('log', { step, text: 'Verifying InvokeAgent broker setup in Dataverse...', cls: 'hdr' });

        const apisXml = `<fetch><entity name="customapi"><attribute name="uniquename"/><filter><condition attribute="uniquename" operator="in"><value>new_InvokeAgent</value><value>new_RunAgentAction</value></condition></filter></entity></fetch>`;
        const stepsXml = `<fetch><entity name="sdkmessageprocessingstep"><attribute name="name"/><link-entity name="sdkmessage" from="sdkmessageid" to="sdkmessageid" alias="msg"><attribute name="name" alias="messagename"/><filter><condition attribute="name" operator="in"><value>new_InvokeAgent</value><value>new_RunAgentAction</value></condition></filter></link-entity></entity></fetch>`;

        const apiOutput = await this._runFetchXml(root, step, apisXml);
        const stepOutput = await this._runFetchXml(root, step, stepsXml);

        const hasInvokeApi = apiOutput.includes('new_InvokeAgent');
        const hasActionApi = apiOutput.includes('new_RunAgentAction');
        const hasInvokeStep = stepOutput.includes('new_InvokeAgent');
        const hasActionStep = stepOutput.includes('new_RunAgentAction');

        this._emit('log', { step, text: `${hasInvokeApi ? '✅' : '❌'} Custom API: new_InvokeAgent`, cls: hasInvokeApi ? 'ok' : 'err' });
        this._emit('log', { step, text: `${hasActionApi ? '✅' : '❌'} Custom API: new_RunAgentAction`, cls: hasActionApi ? 'ok' : 'err' });
        this._emit('log', { step, text: `${hasInvokeStep ? '✅' : '❌'} Plugin step for new_InvokeAgent`, cls: hasInvokeStep ? 'ok' : 'err' });
        this._emit('log', { step, text: `${hasActionStep ? '✅' : '❌'} Plugin step for new_RunAgentAction`, cls: hasActionStep ? 'ok' : 'err' });

        const missing: string[] = [];
        if (!hasInvokeApi) { missing.push('API new_InvokeAgent'); }
        if (!hasActionApi) { missing.push('API new_RunAgentAction'); }
        if (!hasInvokeStep) { missing.push('step for new_InvokeAgent'); }
        if (!hasActionStep) { missing.push('step for new_RunAgentAction'); }

        if (missing.length === 0) {
            return { ok: true, summary: 'All required APIs and steps are present.' };
        }
        return { ok: false, summary: `Missing ${missing.join(', ')}` };
    }

    private _emitOneClickSummary(
        success: boolean,
        status: { connected: boolean; pluginBuilt: boolean; pcfBuilt: boolean; solutionImported: boolean; registrationVerified: boolean },
        detail: string
    ): void {
        this._emit('oneClickSummary', {
            success,
            detail,
            checks: [
                { label: 'Connected to Dataverse', ok: status.connected },
                { label: 'Dataverse plugin built', ok: status.pluginBuilt },
                { label: 'PCF control built', ok: status.pcfBuilt },
                { label: 'Managed solution imported or applied', ok: status.solutionImported },
                { label: 'InvokeAgent APIs and plugin steps verified', ok: status.registrationVerified }
            ]
        });
    }

    private async _importManagedSolution(root: string, step: string, solutionZip: string): Promise<boolean> {
        this._emit('log', { step, text: `Importing managed solution: ${solutionZip}`, cls: 'hdr' });
        const imported = await spawnStream(
            'pac',
            ['solution', 'import', '--path', solutionZip, '--activate-plugins', '--force-overwrite'],
            root,
            (l, isErr) => this._emit('log', { step, text: l, cls: isErr ? 'err' : '' })
        );
        return imported.success;
    }

    private async _ensurePacConnection(root: string, step: string): Promise<boolean> {
        this._emit('log', { step, text: 'Checking Dataverse connection...', cls: 'hdr' });
        const who = await spawnStream(
            'pac', ['auth', 'who'], root,
            (l, isErr) => this._emit('log', { step, text: l, cls: isErr ? 'err' : '' })
        );
        if (who.success) {
            return true;
        }

        const envUrl = this._context.workspaceState.get<string>('copilotPCF.envUrl') || '';
        if (!envUrl || !envUrl.startsWith('https://')) {
            this._emit('log', { step, text: 'No saved environment URL found in wizard state.', cls: 'err' });
            return false;
        }

        this._emit('log', { step, text: `Connecting with saved environment URL: ${envUrl}`, cls: '' });
        const connect = await spawnStream(
            'pac', ['auth', 'create', '--url', envUrl], root,
            (l, isErr) => this._emit('log', { step, text: l, cls: isErr ? 'err' : '' })
        );
        return connect.success;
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
        const req = lib.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Cache-Control': 'no-cache',
                'Pragma': 'no-cache',
                'Upgrade-Insecure-Requests': '1'
            }
        }, (res) => {
            // Follow redirects
            if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
                res.resume();
                const nextUrl = new URL(res.headers.location, url).toString();
                fetchUrl(nextUrl, redirects - 1).then(resolve).catch(reject);
                return;
            }
            if (res.statusCode === 403) {
                res.resume();
                reject(new Error('HTTP 403: this site blocks automated fetches. Try a more specific public page URL (for example, an About/Brand page) or choose colors manually below.'));
                return;
            }

            if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
                res.resume();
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

function getFallbackBrandColors(siteUrl: string): string[] | null {
    try {
        const host = new URL(siteUrl).hostname.toLowerCase().replace(/^www\./, '');

        if (host.includes('microsoft.com')) {
            return ['#0078D4', '#50E6FF', '#5C2D91', '#107C10', '#FFB900', '#D83B01'];
        }
        if (host.includes('github.com')) {
            return ['#24292F', '#2DA44E', '#0969DA', '#8250DF', '#1F2328', '#57606A'];
        }
        if (host.includes('google.com')) {
            return ['#4285F4', '#EA4335', '#FBBC05', '#34A853', '#1A73E8', '#5F6368'];
        }
        if (host.includes('amazon.com')) {
            return ['#232F3E', '#FF9900', '#146EB4', '#37475A', '#F3A847', '#111111'];
        }

        return null;
    } catch {
        return null;
    }
}

/** Darken a #rrggbb hex colour by `amount` (0-255 per channel) */
function darkenHex(hex: string, amount: number): string {
    const n = parseInt(hex.replace('#', ''), 16);
    const r = Math.max(0, (n >> 16) - amount);
    const g = Math.max(0, ((n >> 8) & 0xff) - amount);
    const b = Math.max(0, (n & 0xff) - amount);
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

