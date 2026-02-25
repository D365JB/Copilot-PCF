import * as vscode from 'vscode';
import * as path from 'path';
import * as cp from 'child_process';
import * as fs from 'fs';

export interface RunResult { success: boolean; output: string; }

/** Spawns a process and streams stdout/stderr lines to the webview in real time. */
export function spawnStream(
    cmd: string,
    args: string[],
    cwd: string,
    onLine: (line: string, isErr: boolean) => void,
    env?: NodeJS.ProcessEnv
): Promise<RunResult> {
    return new Promise(resolve => {
        const proc = cp.spawn(cmd, args, {
            cwd,
            shell: true,
            env: { ...process.env, ...env }
        });

        let out = '';

        const handle = (data: Buffer, isErr: boolean) => {
            const text = data.toString();
            out += text;
            text.split(/\r?\n/).forEach(line => {
                if (line.trim()) { onLine(line, isErr); }
            });
        };

        proc.stdout.on('data', d => handle(d, false));
        proc.stderr.on('data', d => handle(d, true));

        proc.on('close', code => {
            resolve({ success: code === 0, output: out });
        });

        proc.on('error', err => {
            onLine(`ERROR: ${err.message}`, true);
            resolve({ success: false, output: err.message });
        });
    });
}

export function getWorkspaceRoot(): string {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
        throw new Error(
            'No workspace folder is open.\n\nPlease open the CopilotStudioPCF folder:\nFile → Open Folder → select CopilotStudioPCF'
        );
    }
    return folders[0].uri.fsPath;
}

export function saveGeneratedConfig(root: string, json: string): void {
    const outDir = path.join(root, 'DataverseAgentBroker', 'config');
    if (!fs.existsSync(outDir)) { fs.mkdirSync(outDir, { recursive: true }); }
    fs.writeFileSync(path.join(outDir, 'agent-config.generated.json'), json, 'utf8');
}
