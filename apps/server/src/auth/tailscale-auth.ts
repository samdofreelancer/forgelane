import type { FastifyRequest } from 'fastify';

export interface TailscaleAuthConfig {
  allowedUsers: readonly string[];
}

export function isAllowedTailscaleUser(
  request: FastifyRequest,
  config: TailscaleAuthConfig | undefined,
): boolean {
  const login = request.headers['tailscale-user-login'];
  if (typeof login !== 'string' || !config?.allowedUsers.length) return false;
  const normalizedLogin = login.trim().toLowerCase();
  return config.allowedUsers.some((user) => user.toLowerCase() === normalizedLogin);
}
