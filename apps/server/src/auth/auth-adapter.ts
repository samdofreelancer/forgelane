export interface AuthAdapter {
  authenticate(token: string | undefined): Promise<boolean>;
}
