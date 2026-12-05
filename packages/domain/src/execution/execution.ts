import type { DomainError, Result } from '../result';

export type ExecutionProvider = 'opencode' | 'codex' | 'claude_code';
export type ExecutionStatus = 'starting' | 'running' | 'completed' | 'failed' | 'stopped';

export interface Execution {
  id: string;
  taskId: string;
  provider: ExecutionProvider;
  status: ExecutionStatus;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface CreateExecutionInput {
  id: string;
  taskId: string;
  provider: ExecutionProvider;
}

export function createExecution(input: CreateExecutionInput): Execution {
  return {
    ...input,
    status: 'starting',
    startedAt: null,
    finishedAt: null,
  };
}

export function markExecutionRunning(
  execution: Execution,
  startedAt: Date,
): Result<Execution, DomainError> {
  if (execution.status !== 'starting') {
    return {
      ok: false,
      error: {
        code: 'INVALID_EXECUTION_TRANSITION',
        message: 'Only a starting execution can become running',
      },
    };
  }

  return {
    ok: true,
    value: {
      ...execution,
      status: 'running',
      startedAt,
    },
  };
}

export function finishExecution(
  execution: Execution,
  outcome: Extract<ExecutionStatus, 'completed' | 'failed' | 'stopped'>,
  finishedAt: Date,
): Result<Execution, DomainError> {
  if (execution.status !== 'starting' && execution.status !== 'running') {
    return {
      ok: false,
      error: {
        code: 'INVALID_EXECUTION_TRANSITION',
        message: 'Cannot finish an execution that is already terminal',
      },
    };
  }

  if (execution.startedAt && finishedAt < execution.startedAt) {
    return {
      ok: false,
      error: {
        code: 'INVALID_EXECUTION_TRANSITION',
        message: 'Execution cannot finish before it started',
      },
    };
  }

  return {
    ok: true,
    value: {
      ...execution,
      status: outcome,
      finishedAt,
    },
  };
}
