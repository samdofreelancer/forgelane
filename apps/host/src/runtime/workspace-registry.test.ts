import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkspaceRegistry } from './workspace-registry';

describe('WorkspaceRegistry', () => {
  let directory: string;
  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it('resolves an opaque ID to a canonical allow-listed directory', async () => {
    directory = await mkdtemp(join(tmpdir(), 'forgelane-workspace-'));
    const registry = await WorkspaceRegistry.fromEntries({ repo: directory });
    await expect(registry.resolve('repo')).resolves.toBe(directory);
  });

  it('rejects unknown workspace IDs', async () => {
    const registry = await WorkspaceRegistry.fromEntries({});
    await expect(registry.resolve('C:/not-registered')).rejects.toThrow(/not registered/i);
  });
});
