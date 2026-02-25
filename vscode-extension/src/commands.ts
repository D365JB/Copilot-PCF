import * as vscode from 'vscode';
import * as path from 'path';
import { WizardPanel } from './wizardPanel';

function getWorkspaceRoot(): string {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
        throw new Error('No workspace folder open. Please open the CopilotStudioPCF folder in VS Code.');
    }
    return folders[0].uri.fsPath;
}

function runInTerminal(name: string, commands: string[]): vscode.Terminal {
    const existing = vscode.window.terminals.find(t => t.name === name);
    const term = existing ?? vscode.window.createTerminal({ name, iconPath: new vscode.ThemeIcon('wand') });
    term.show(false);
    for (const cmd of commands) {
        term.sendText(cmd);
    }
    return term;
}

export function registerCommands(context: vscode.ExtensionContext): void {

    // ── Check Prerequisites ────────────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.checkPrereqs', () => {
            runInTerminal('🔍 Prereqs', [
                'Write-Host "Checking prerequisites..." -ForegroundColor Cyan',
                'Write-Host ""',
                'Write-Host "Node / npm:" -NoNewline; node --version 2>$null && npm --version 2>$null || Write-Host " ❌ NOT FOUND — install from https://nodejs.org" -ForegroundColor Red',
                'Write-Host "dotnet:   " -NoNewline; dotnet --version 2>$null || Write-Host " ❌ NOT FOUND — install .NET 8 SDK" -ForegroundColor Red',
                'Write-Host "pac CLI:  " -NoNewline; pac --version 2>$null || Write-Host " ❌ NOT FOUND — install Power Platform CLI" -ForegroundColor Red',
                'Write-Host "az CLI:   " -NoNewline; az version --query \'"azure-cli"\' -o tsv 2>$null || Write-Host " ❌ NOT FOUND — optional, only needed for Azure deploy" -ForegroundColor DarkYellow',
                'Write-Host ""',
                'Write-Host "✅ Prereq check complete." -ForegroundColor Green'
            ]);
        })
    );

    // ── Build PCF Control ─────────────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.buildControl', () => {
            try {
                const root = getWorkspaceRoot();
                const controlDir = path.join(root, 'CopilotAgentControl');
                runInTerminal('🔨 Build PCF', [
                    `Set-Location "${controlDir}"`,
                    'Write-Host "Installing npm packages..." -ForegroundColor Cyan',
                    'npm install',
                    'Write-Host "Building PCF control..." -ForegroundColor Cyan',
                    'npm run build',
                    'Write-Host "✅ PCF control built." -ForegroundColor Green'
                ]);
            } catch (e: unknown) {
                vscode.window.showErrorMessage((e as Error).message);
            }
        })
    );

    // ── Build Plugin Assembly ─────────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.buildPlugin', () => {
            try {
                const root = getWorkspaceRoot();
                const projDir = path.join(root, 'DataverseAgentBroker', 'src', 'Contoso.Copilot.Broker');
                runInTerminal('🔨 Build Plugin', [
                    `Set-Location "${projDir}"`,
                    'Write-Host "Building Dataverse plugin..." -ForegroundColor Cyan',
                    'dotnet build',
                    'Write-Host "✅ Plugin built." -ForegroundColor Green'
                ]);
            } catch (e: unknown) {
                vscode.window.showErrorMessage((e as Error).message);
            }
        })
    );

    // ── Connect to Dynamics 365 ───────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.connectD365', async () => {
            const url = await vscode.window.showInputBox({
                title: 'Connect to Dynamics 365',
                prompt: 'Enter your environment URL',
                placeHolder: 'https://yourorg.crm.dynamics.com',
                validateInput: v => v && v.startsWith('https://') ? null : 'Must start with https://'
            });
            if (!url) { return; }

            // Persist URL for other commands
            await context.workspaceState.update('copilotPCF.envUrl', url);

            runInTerminal('🔗 Connect D365', [
                `Write-Host "Connecting to $('${url}')..." -ForegroundColor Cyan`,
                `pac auth create --url "${url}"`,
                'Write-Host "✅ Connected. Run \\"pac auth list\\" to verify." -ForegroundColor Green'
            ]);

            // Notify wizard panel if open
            WizardPanel.postMessage({ type: 'envSaved', url });
        })
    );

    // ── Push PCF Control to D365 ──────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.pushControl', async () => {
            try {
                const root = getWorkspaceRoot();
                const controlDir = path.join(root, 'CopilotAgentControl');
                const envUrl = context.workspaceState.get<string>('copilotPCF.envUrl') ?? '';

                if (!envUrl) {
                    vscode.window.showWarningMessage('Run "Connect to Dynamics 365" first.');
                    return;
                }

                runInTerminal('🚀 Push PCF', [
                    `Set-Location "${controlDir}"`,
                    'Write-Host "Pushing PCF control to Dynamics 365..." -ForegroundColor Cyan',
                    'pac pcf push --publisher-prefix new',
                    'Write-Host "✅ PCF control pushed!" -ForegroundColor Green',
                    'Write-Host "It will appear in the model-driven app as a custom control within a few minutes." -ForegroundColor DarkGray'
                ]);
            } catch (e: unknown) {
                vscode.window.showErrorMessage((e as Error).message);
            }
        })
    );

    // ── Import Full Solution ──────────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.importSolution', async () => {
            const uri = await vscode.window.showOpenDialog({
                title: 'Select Solution ZIP',
                filters: { 'Solution ZIP': ['zip'] },
                canSelectMany: false
            });
            if (!uri || uri.length === 0) { return; }

            const zipPath = uri[0].fsPath;
            runInTerminal('📦 Import Solution', [
                `Write-Host "Importing solution: ${zipPath}" -ForegroundColor Cyan`,
                `pac solution import --path "${zipPath}" --activate-plugins --force-overwrite`,
                'Write-Host "✅ Solution imported." -ForegroundColor Green'
            ]);
        })
    );

    // ── Generate Agent Config ─────────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.generateConfig', () => {
            WizardPanel.createOrShow(context);
            WizardPanel.postMessage({ type: 'navigateTo', step: 'config' });
        })
    );
}
