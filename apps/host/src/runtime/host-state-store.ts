import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export interface HostStateStore {
  loadAutoConnect(): Promise<boolean>;
  saveAutoConnect(enabled: boolean): Promise<void>;
}

export function defaultHostStatePath(): string {
  return (
    (Reflect.get(process.env, 'FORGELANE_HOST_STATE_PATH') as string | undefined) ??
    join(homedir(), '.forgelane', 'agent-host-state.json')
  );
}

export class FileHostStateStore implements HostStateStore {
  constructor(private readonly filePath = defaultHostStatePath()) {}

  async loadAutoConnect(): Promise<boolean> {
    let contents: string;
    try {
      contents = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return true;
      throw error;
    }

    let state: unknown;
    try {
      state = JSON.parse(contents);
    } catch {
      throw new Error('Agent Host state file is not valid JSON');
    }
    if (
      typeof state !== 'object' ||
      state === null ||
      !('openCodeAutoConnect' in state) ||
      typeof state.openCodeAutoConnect !== 'boolean'
    ) {
      throw new Error('Agent Host state file has an invalid OpenCode auto-connect setting');
    }
    return state.openCodeAutoConnect;
  }

  async saveAutoConnect(enabled: boolean): Promise<void> {
    const directory = dirname(this.filePath);
    await mkdir(directory, { recursive: true });

    const temporaryPath = join(directory, `.${basename(this.filePath)}.${randomUUID()}.tmp`);
    try {
      await writeFile(temporaryPath, JSON.stringify({ openCodeAutoConnect: enabled }), {
        encoding: 'utf8',
        flag: 'wx',
      });
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
  }
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
