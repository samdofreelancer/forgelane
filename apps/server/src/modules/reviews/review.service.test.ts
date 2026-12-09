import { describe, expect, it, vi } from 'vitest';
import { ReviewService } from './review.service';

const task = {
  id: '22222222-2222-4222-8222-222222222222',
  projectId: '11111111-1111-4111-8111-111111111111',
  title: 'Feature',
  description: null,
  status: 'review' as const,
  currentExecutionId: '33333333-3333-4333-8333-333333333333',
  createdAt: new Date(),
  updatedAt: new Date(),
};

function setup() {
  const dependencies = {
    tasks: {
      getById: vi.fn().mockResolvedValue(task),
      save: vi.fn().mockImplementation(async (input) => input),
    },
    executions: {
      requestChanges: vi
        .fn()
        .mockResolvedValue({ execution: { status: 'running' }, session: { id: 'session-2' } }),
    },
  };
  return { dependencies, service: new ReviewService(dependencies as never) };
}

describe('ReviewService', () => {
  it('requires the task to be in Review and transitions it to Done on approval', async () => {
    const { dependencies, service } = setup();
    const result = await service.approve(task.id);
    expect(result.status).toBe('done');
    expect(dependencies.tasks.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'done' }),
    );
  });

  it('delegates Request Changes to a new execution with the review feedback', async () => {
    const { dependencies, service } = setup();
    await service.requestChanges(task.id, { feedback: 'Add coverage' });
    expect(dependencies.executions.requestChanges).toHaveBeenCalledWith(task.id, {
      feedback: 'Add coverage',
    });
  });

  it('rejects empty review feedback before creating another execution', async () => {
    const { dependencies, service } = setup();
    await expect(service.requestChanges(task.id, { feedback: '   ' })).rejects.toMatchObject({
      status: 400,
      code: 'feedback_required',
    });
    expect(dependencies.executions.requestChanges).not.toHaveBeenCalled();
  });
});
