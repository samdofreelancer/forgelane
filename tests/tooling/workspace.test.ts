import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Manifest {
  name?: string;
  workspaces?: string[];
  scripts?: Record<string, string>;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function readJson(relativePath: string): Manifest {
  return JSON.parse(readFileSync(resolve(root, relativePath), 'utf8')) as Manifest;
}

describe('workspace foundation', () => {
  it('declares all apps and shared packages', () => {
    const manifest = readJson('package.json');
    const workspaces = manifest.workspaces ?? [];

    expect(workspaces).toContain('apps/*');
    expect(workspaces).toContain('packages/*');

    for (const name of [
      '@forgelane/web',
      '@forgelane/server',
      '@forgelane/host',
      '@forgelane/domain',
      '@forgelane/contracts',
      '@forgelane/config',
    ]) {
      const packageName = name.split('/').at(1);
      if (!packageName) throw new Error('Invalid workspace package name');

      const packagePath = join(
        ['web', 'server', 'host'].includes(packageName) ? 'apps' : 'packages',
        packageName,
        'package.json',
      );

      expect(readJson(packagePath).name).toBe(name);
    }
  });

  it('exposes the required engineering scripts', () => {
    const scripts = readJson('package.json').scripts ?? {};

    for (const script of [
      'typecheck',
      'lint',
      'test',
      'test:integration',
      'test:e2e',
      'dev',
      'build',
    ]) {
      expect(typeof scripts[script]).toBe('string');
    }
  });
});
