import { spawn } from 'node:child_process';

export type OpenCodeCliRunner = (args: readonly string[]) => Promise<string>;

export interface OpenCodeServiceConnectionOptions {
  command?: string;
  runCli?: OpenCodeCliRunner;
}

export interface OpenCodeConnection {
  baseUrl: string;
  password: string;
}

function runCli(command: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      shell: process.platform === 'win32',
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || `OpenCode CLI exited with code ${code}`));
    });
  });
}

export class OpenCodeServiceConnection {
  private readonly runner: OpenCodeCliRunner;

  constructor(options: OpenCodeServiceConnectionOptions = {}) {
    const command = options.command ?? 'opencode';
    this.runner = options.runCli ?? ((args) => runCli(command, args));
  }

  async connect(): Promise<OpenCodeConnection> {
    let status: string;
    try {
      status = await this.runner(['service', 'status']);
    } catch {
      await this.runner(['service', 'start']);
      status = await this.runner(['service', 'status']);
    }

    status = typeof status === 'string' ? status : '';
    let baseUrl = status.match(/https?:\/\/[^\s]+/)?.[0];
    if (!baseUrl) {
      await this.runner(['service', 'start']);
      status = await this.runner(['service', 'status']);
      status = typeof status === 'string' ? status : '';
      baseUrl = status.match(/https?:\/\/[^\s]+/)?.[0];
    }
    if (!baseUrl) throw new Error('OpenCode service status did not return a server URL');

    baseUrl = baseUrl.replace('0.0.0.0', '127.0.0.1');
    const password = (await this.runner(['service', 'get', 'password'])).trim();
    if (!password) throw new Error('OpenCode service did not provide an authentication password');

    return { baseUrl, password };
  }
}
