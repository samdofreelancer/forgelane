import { createHash, timingSafeEqual } from 'node:crypto';
import type { AuthAdapter } from './auth-adapter';

export class StaticTokenAuthAdapter implements AuthAdapter {
  private readonly expectedDigest: Buffer;

  constructor(token: string) {
    if (token.length < 32) {
      throw new Error('Local auth token must contain at least 32 characters');
    }
    this.expectedDigest = createHash('sha256').update(token).digest();
  }

  async authenticate(token: string | undefined): Promise<boolean> {
    if (!token) return false;
    const suppliedDigest = createHash('sha256').update(token).digest();
    return timingSafeEqual(this.expectedDigest, suppliedDigest);
  }
}
