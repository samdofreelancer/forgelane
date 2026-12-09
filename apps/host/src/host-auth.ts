import { createHash, timingSafeEqual } from 'node:crypto';

export class HostAuth {
  private readonly expectedDigest: Buffer;

  constructor(secret: string) {
    if (secret.length < 32) throw new Error('Host secret must contain at least 32 characters');
    this.expectedDigest = createHash('sha256').update(secret).digest();
  }

  authenticate(authorization: string | undefined): boolean {
    if (!authorization?.startsWith('Bearer ')) return false;
    const token = authorization.slice('Bearer '.length);
    const suppliedDigest = createHash('sha256').update(token).digest();
    return timingSafeEqual(this.expectedDigest, suppliedDigest);
  }
}
