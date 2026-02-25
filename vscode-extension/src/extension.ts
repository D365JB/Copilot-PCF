import * as vscode from 'vscode';
import { WizardPanel } from './wizardPanel';

export function activate(context: vscode.ExtensionContext): void {
    // Single entry point — all logic lives in WizardPanel
    context.subscriptions.push(
        vscode.commands.registerCommand('copilotPCF.openWizard', () => {
            WizardPanel.createOrShow(context);
        })
    );

    // Auto-open walkthrough on first install
    const isFirstRun = context.globalState.get<boolean>('copilotPCF.firstRun', true);
    if (isFirstRun) {
        context.globalState.update('copilotPCF.firstRun', false);
        vscode.commands.executeCommand(
            'workbench.action.openWalkthrough',
            'contoso.copilot-agent-pcf-setup#copilotPCF.setup'
        );
    }
}

export function deactivate(): void {}
