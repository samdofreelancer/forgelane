import { describe, expect, it, vi } from 'vitest';
import { OpenCodeServiceConnection } from './opencode-service-connection';

describe('OpenCode shared service connection', () => {
  it('connects to the existing service without restarting it', async () => {
    const runCli = vi
      .fn()
      .mockResolvedValueOnce('http://127.0.0.1:28894')
      .mockResolvedValueOnce('local-service-password');
    const connection = await new OpenCodeServiceConnection({ runCli }).connect();

    expect(connection).toEqual({
      baseUrl: 'http://127.0.0.1:28894',
      password: 'local-service-password',
    });
    expect(runCli).toHaveBeenNthCalledWith(1, ['service', 'status']);
    expect(runCli).toHaveBeenNthCalledWith(2, ['service', 'get', 'password']);
  });

  it('starts the shared service only when status reports it is unavailable', async () => {
    const runCli = vi
      .fn()
      .mockRejectedValueOnce(new Error('service stopped'))
      .mockResolvedValueOnce('OpenCode service started')
      .mockResolvedValueOnce('http://127.0.0.1:28894')
      .mockResolvedValueOnce('local-service-password');

    await expect(new OpenCodeServiceConnection({ runCli }).connect()).resolves.toMatchObject({
      baseUrl: 'http://127.0.0.1:28894',
    });
    expect(runCli).toHaveBeenNthCalledWith(2, ['service', 'start']);
  });

  it('starts the shared service when status resolves without a server URL', async () => {
    const runCli = vi
      .fn()
      .mockResolvedValueOnce('stopped')
      .mockResolvedValueOnce('OpenCode service started')
      .mockResolvedValueOnce('http://0.0.0.0:28894')
      .mockResolvedValueOnce('local-service-password');

    await expect(new OpenCodeServiceConnection({ runCli }).connect()).resolves.toEqual({
      baseUrl: 'http://127.0.0.1:28894',
      password: 'local-service-password',
    });
  });

  it('fails closed when the service does not expose a URL or password', async () => {
    const noUrl = vi.fn().mockResolvedValueOnce('service unavailable');
    await expect(new OpenCodeServiceConnection({ runCli: noUrl }).connect()).rejects.toThrow(
      /did not return a server URL/i,
    );

    const noPassword = vi
      .fn()
      .mockResolvedValueOnce('http://127.0.0.1:28894')
      .mockResolvedValueOnce('');
    await expect(new OpenCodeServiceConnection({ runCli: noPassword }).connect()).rejects.toThrow(
      /did not provide an authentication password/i,
    );
  });
});
