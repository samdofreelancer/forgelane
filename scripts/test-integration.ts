import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';

const containerName = `forgelane-integration-${process.pid}`;
const databaseUrl = 'postgresql://forgelane:forgelane@127.0.0.1:55432/forgelane_test';
const bun = process.platform === 'win32' ? join(homedir(), '.bun', 'bin', 'bun.exe') : 'bun';

function run(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  allowFailure = false,
): void {
  const result = spawnSync(command, args, {
    env,
    stdio: 'inherit',
    windowsHide: true,
    shell: process.platform === 'win32' && command === 'docker',
  });

  if (!allowFailure && result.status !== 0) {
    throw new Error(['Command failed:', command, args.join(' ')].join(' '));
  }
}

async function waitForPostgres(connectionString: string): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const client = new Client({ connectionString });
    try {
      await client.connect();
      await client.query('select 1');
      await client.end();
      return;
    } catch {
      await client.end().catch(() => undefined);
      await delay(1000);
    }
  }

  throw new Error('PostgreSQL did not become ready within 30 seconds');
}

async function main(): Promise<void> {
  if (Reflect.get(process.env, 'TEST_DATABASE_URL') || process.platform !== 'win32') {
    run(bun, ['run', 'test:integration:vitest']);
    return;
  }

  try {
    run('docker', [
      'run',
      '-d',
      '--name',
      containerName,
      '-e',
      'POSTGRES_DB=forgelane_test',
      '-e',
      'POSTGRES_USER=forgelane',
      '-e',
      'POSTGRES_PASSWORD=forgelane',
      '-p',
      '55432:5432',
      'postgres:16-alpine',
    ]);
    await waitForPostgres(databaseUrl);
    run(bun, ['run', 'test:integration:vitest'], {
      ...process.env,
      TEST_DATABASE_URL: databaseUrl,
    });
  } finally {
    run('docker', ['rm', '-f', containerName], process.env, true);
  }
}

main().catch((error: unknown) => {
  process.stderr.write([String(error), ''].join('\n'));
  process.exitCode = 1;
});
