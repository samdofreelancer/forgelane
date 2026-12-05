import { describe, expect, it } from 'vitest';
import { createExecution, finishExecution, markExecutionRunning } from './execution';

describe('execution lifecycle', () => {
  it('creates an execution before provider startup is confirmed', () => {
    const execution = createExecution({
      id: 'execution-1',
      taskId: 'task-1',
      provider: 'opencode',
    });

    expect(execution.status).toBe('starting');
    expect(execution.startedAt).toBeNull();
    expect(execution.finishedAt).toBeNull();
  });

  it.each(['completed', 'failed', 'stopped'] as const)(
    'records terminal outcome %s exactly once',
    (status) => {
      const execution = createExecution({
        id: 'execution-1',
        taskId: 'task-1',
        provider: 'opencode',
      });
      const finishedAt = new Date('2026-12-05T01:00:00.000Z');
      const result = finishExecution({ ...execution, status: 'running' }, status, finishedAt);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.status).toBe(status);
        expect(result.value.finishedAt).toEqual(finishedAt);
      }
    },
  );

  it('rejects a second terminal transition', () => {
    const execution = {
      ...createExecution({ id: 'execution-1', taskId: 'task-1', provider: 'opencode' }),
      status: 'completed' as const,
      finishedAt: new Date('2026-12-05T01:00:00.000Z'),
    };
    const result = finishExecution(execution, 'stopped', new Date('2026-12-05T02:00:00.000Z'));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_EXECUTION_TRANSITION');
  });

  it('marks an execution running only after provider startup is confirmed', () => {
    const execution = createExecution({
      id: 'execution-1',
      taskId: 'task-1',
      provider: 'opencode',
    });
    const startedAt = new Date('2026-12-05T00:30:00.000Z');
    const result = markExecutionRunning(execution, startedAt);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe('running');
      expect(result.value.startedAt).toEqual(startedAt);
    }
  });
});
