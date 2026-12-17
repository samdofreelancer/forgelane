import { describe, expect, it } from 'vitest';
import type { Task } from './task';
import { transitionTask } from './task-transition';

const timestamp = new Date('2026-12-05T00:00:00.000Z');

function task(status: Task['status'] = 'open'): Task {
  return {
    id: 'task-1',
    projectId: 'project-1',
    title: 'Implement lifecycle',
    description: null,
    labels: [],
    dueDate: null,
    status,
    currentExecutionId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

describe('task lifecycle', () => {
  it('starts an execution as the only Open to In Progress transition', () => {
    const result = transitionTask(task(), { type: 'start_execution', executionId: 'execution-1' });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe('in_progress');
      expect(result.value.currentExecutionId).toBe('execution-1');
    }
  });

  it.each(['agent_completed', 'agent_stopped'] as const)(
    '%s moves an active task to Review, never Done',
    (type) => {
      const active = { ...task('in_progress'), currentExecutionId: 'execution-1' };
      const result = transitionTask(active, { type });

      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.status).toBe('review');
    },
  );

  it('requires human approval to move Review to Done', () => {
    const result = transitionTask(task('review'), { type: 'approve_review' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe('done');
  });

  it('moves Review back to In Progress when changes are requested', () => {
    const reviewTask = { ...task('review'), currentExecutionId: 'execution-1' };
    const result = transitionTask(reviewTask, {
      type: 'request_changes',
      executionId: 'execution-2',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe('in_progress');
      expect(result.value.currentExecutionId).toBe('execution-2');
    }
  });

  it('can move an active task into Monitoring for an external wait', () => {
    const active = { ...task('in_progress'), currentExecutionId: 'execution-1' };
    const result = transitionTask(active, { type: 'set_monitoring' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe('monitoring');
  });

  it.each([
    [task(), { type: 'approve_review' }],
    [task(), { type: 'agent_completed' }],
    [task('in_progress'), { type: 'approve_review' }],
    [task('review'), { type: 'agent_completed' }],
    [task('done'), { type: 'request_changes' }],
  ] as const)('rejects invalid transitions without mutating the task', (input, command) => {
    const before = { ...input };
    const result = transitionTask(input, command);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_TRANSITION');
    expect(input).toEqual(before);
  });

  it('returns a monitored task to Review when the external wait completes', () => {
    const monitored = { ...task('monitoring'), currentExecutionId: 'execution-1' };
    const result = transitionTask(monitored, { type: 'monitoring_completed' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe('review');
  });
});
