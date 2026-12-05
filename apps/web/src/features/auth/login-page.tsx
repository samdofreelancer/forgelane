import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { apiClient } from '../../lib/api-client';
export function LoginPage() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState('');
  const login = useMutation({
    mutationFn: apiClient.login,
    onSuccess: async () => {
      setToken('');
      await queryClient.invalidateQueries({ queryKey: ['auth-session'] });
    },
  });
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    login.mutate(token);
  }
  return (
    <main className="login-shell">
      <section className="login-card panel">
        <span className="brand-mark login-mark">F</span>
        <p className="eyebrow">PRIVATE WORKSPACE</p>
        <h1>Welcome to ForgeLane</h1>
        <p className="muted">Enter the local access token configured on your ForgeLane server.</p>
        <form className="form-stack" onSubmit={submit}>
          <label htmlFor="server-token">Server access token</label>
          <input
            id="server-token"
            type="password"
            autoComplete="current-password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            minLength={32}
            maxLength={512}
            required
          />
          {login.isError && (
            <p className="error-text" role="alert">
              {login.error.message}
            </p>
          )}
          <button
            className="button button-primary login-button"
            type="submit"
            disabled={login.isPending || token.length < 32}
          >
            <LockKeyhole size={16} /> {login.isPending ? 'Connecting…' : 'Connect'}
          </button>
        </form>
        <p className="login-footnote">
          Your token is exchanged for a secure, HttpOnly browser session.
        </p>
      </section>
    </main>
  );
}
