export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export interface DomainError {
  code: 'INVALID_TRANSITION' | 'INVALID_EXECUTION_TRANSITION';
  message: string;
}
