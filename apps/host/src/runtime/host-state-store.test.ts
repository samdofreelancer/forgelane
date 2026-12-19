import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileHostStateStore } from './host-state-store';

describe('FileHostStateStore', () => {
  let directory = '';

  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it('defaults auto-connect to enabled when no state file exists', async () => {
    directory = await mkdtemp(join(tmpdir(), 'forgelane-host-state-'));
    const store = new FileHostStateStore(join(directory, 'state.json'));
    await expect(store.loadAutoConnect()).resolves.toBe(true);
  });

  it('persists the auto-connect preference', async () => {
    directory = await mkdtemp(join(tmpdir(), 'forgelane-host-state-'));
    const path = join(directory, 'nested', 'state.json');
    const store = new FileHostStateStore(path);

    await store.saveAutoConnect(false);
    await store.saveAutoConnect(true);
    await store.saveAutoConnect(false);

    await expect(new FileHostStateStore(path).loadAutoConnect()).resolves.toBe(false);
    await expect(readFile(path, 'utf8')).resolves.toBe('{"openCodeAutoConnect":false}');
  });

  it('rejects malformed state instead of silently restoring the default', async () => {
    directory = await mkdtemp(join(tmpdir(), 'forgelane-host-state-'));
    const path = join(directory, 'state.json');
    const store = new FileHostStateStore(path);
    await store.saveAutoConnect(true);
    await (await import('node:fs/promises')).writeFile(path, '{"openCodeAutoConnect":"yes"}');

    await expect(store.loadAutoConnect()).rejects.toThrow('invalid OpenCode auto-connect setting');
  });
});
