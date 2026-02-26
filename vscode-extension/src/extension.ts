import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { WizardPanel } from './wizardPanel';
import { registerCommands } from './commands';

export function activate(context: vscode.ExtensionContext): void {
    // Single entry point — all logic lives in WizardPanel
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.openWizard', () => {
            WizardPanel.createOrShow(context);
        })
    );

    // Register all additional terminal-based commands
    registerCommands(context);

    // Auto-open walkthrough on first install
    const isFirstRun = context.globalState.get<boolean>('copilotPCF.firstRun', true);
    if (isFirstRun) {
        context.globalState.update('copilotPCF.firstRun', false);
        vscode.commands.executeCommand(
            'workbench.action.openWalkthrough',
            'contoso.copilot-agent-pcf-setup#copilotPCF.setup'
        );
    }

    // Re-open wizard after VS Code reloads into the freshly cloned workspace.
    // We use a sentinel file in the workspace root instead of globalState because
    // globalState.update() is not guaranteed to flush before the extension host
    // is destroyed by vscode.openFolder.
    const folders = vscode.workspace.workspaceFolders;
    if (folders && folders.length > 0) {
        const sentinelPath = path.join(folders[0].uri.fsPath, '.copilot-pcf-wizard');
        if (fs.existsSync(sentinelPath)) {
            const step = parseInt(fs.readFileSync(sentinelPath, 'utf8').trim(), 10) || 1;
            try { fs.unlinkSync(sentinelPath); } catch { /* ignore */ }
            setTimeout(() => {
                WizardPanel.createOrShow(context, step);

                // Defensive fallback: if panel did not materialize in the new
                // window for any reason, trigger the command path explicitly.
                setTimeout(() => {
                    if (!WizardPanel.currentPanel) {
                        void vscode.commands.executeCommand('copilotPCF.openWizard');
                        setTimeout(() => {
                            WizardPanel.postMessage({ type: 'navigateTo', step });
                        }, 500);
                    }
                }, 1600);
            }, 600);
        }
    }
}

export function deactivate(): void {}
