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
    const result = transitionTask(active, { type: 'manual_move', targetStatus: 'monitoring' });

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

  it('reopens a Done task into Open and clears the previous execution', () => {
    const completed = { ...task('done'), currentExecutionId: 'old-execution' };
    const result = transitionTask(completed, { type: 'reopen_task' });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe('open');
      expect(result.value.currentExecutionId).toBeNull();
    }
  });

  it.each([
    ['open', 'done'],
    ['in_progress', 'review'],
    ['in_progress', 'monitoring'],
    ['review', 'in_progress'],
    ['review', 'monitoring'],
    ['monitoring', 'in_progress'],
    ['monitoring', 'done'],
  ] as const)('allows the manual workflow transition %s -> %s', (from, to) => {
    const result = transitionTask(task(from), { type: 'manual_move', targetStatus: to });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe(to);
  });

  it.each([
    ['open', 'review'],
    ['in_progress', 'done'],
    ['review', 'open'],
    ['monitoring', 'review'],
    ['done', 'in_progress'],
  ] as const)('rejects a manual workflow transition outside the matrix: %s -> %s', (from, to) => {
    const result = transitionTask(task(from), { type: 'manual_move', targetStatus: to });

    expect(result.ok).toBe(false);
  });
});
