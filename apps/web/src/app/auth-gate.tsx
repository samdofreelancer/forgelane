import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { LoginPage } from '../features/auth/login-page';
import { apiClient } from '../lib/api-client';
export function AuthGate({ children }: { children: ReactNode }) {
  const session = useQuery({
    queryKey: ['auth-session'],
    queryFn: apiClient.getSession,
    staleTime: 60000,
    retry: false,
  });
  if (session.isPending)
    return (
      <main className="login-shell">
        <div className="state-panel">Checking your session…</div>
      </main>
    );
  if (session.isError || !session.data.authenticated) return <LoginPage />;
  return children;
}
