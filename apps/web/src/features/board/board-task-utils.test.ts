import { describe, expect, it } from 'vitest';
import type { Task } from '../../lib/api-client';
import { filterBoardTasks, getDueDateState, sortBoardTasks } from './board-task-utils';

const labelA = {
  id: '11111111-1111-4111-8111-111111111111',
  projectId: 'p',
  name: 'Bug',
  color: '#ff0000',
};
const labelB = {
  id: '22222222-2222-4222-8222-222222222222',
  projectId: 'p',
  name: 'Urgent',
  color: '#ffaa00',
};
function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    projectId: 'p',
    title: id,
    description: null,
    checklist: [],
    labels: [],
    dueDate: null,
    status: 'open',
    currentExecutionId: null,
    createdAt: new Date('2026-12-01'),
    updatedAt: new Date('2026-12-01'),
    ...overrides,
  };
}

describe('board task utilities', () => {
  it('classifies overdue, today, seven days, eight days, and missing due dates', () => {
    expect(getDueDateState('2026-12-16', '2026-12-17')).toBe('overdue');
    expect(getDueDateState('2026-12-17', '2026-12-17')).toBe('soon');
    expect(getDueDateState('2026-12-24', '2026-12-17')).toBe('soon');
    expect(getDueDateState('2026-12-25', '2026-12-17')).toBe('upcoming');
    expect(getDueDateState(null, '2026-12-17')).toBe('none');
  });

  it('supports Any/All label matching and AND composition with search and due filters', () => {
    const tasks = [
      task('first', { title: 'Fix API bug', labels: [labelA, labelB], dueDate: '2026-12-20' }),
      task('second', { title: 'Fix UI bug', labels: [labelA], dueDate: '2026-12-30' }),
      task('third', { title: 'Write docs', labels: [labelB], dueDate: null }),
    ];
    const base = { search: 'fix', labelIds: [labelA.id, labelB.id], dueDate: 'all' as const };
    expect(
      filterBoardTasks(tasks, { ...base, labelMatch: 'any' }, '2026-12-17').map((item) => item.id),
    ).toEqual(['first', 'second']);
    expect(
      filterBoardTasks(tasks, { ...base, labelMatch: 'all' }, '2026-12-17').map((item) => item.id),
    ).toEqual(['first']);
    expect(
      filterBoardTasks(tasks, { ...base, labelMatch: 'any', dueDate: 'soon' }, '2026-12-17').map(
        (item) => item.id,
      ),
    ).toEqual(['first']);
    expect(
      filterBoardTasks(
        tasks,
        { search: 'missing', labelIds: [], labelMatch: 'any', dueDate: 'all' },
        '2026-12-17',
      ),
    ).toEqual([]);
  });

  it('sorts due dates ascending with undated tasks last and keeps default order', () => {
    const tasks = [
      task('later', { dueDate: '2026-12-30' }),
      task('none'),
      task('early', { dueDate: '2026-12-20' }),
    ];
    expect(sortBoardTasks(tasks, 'default').map((item) => item.id)).toEqual([
      'later',
      'none',
      'early',
    ]);
    expect(sortBoardTasks(tasks, 'due-date').map((item) => item.id)).toEqual([
      'early',
      'later',
      'none',
    ]);
  });
});
