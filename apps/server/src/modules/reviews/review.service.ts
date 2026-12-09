import type { TaskRepository } from '@forgelane/database';
import { transitionTask } from '@forgelane/domain';
import type { ExecutionService } from '../executions/execution.service';

export class ReviewServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ReviewServiceError';
  }
}

export class ReviewService {
  constructor(
    private readonly dependencies: {
      tasks: Pick<TaskRepository, 'getById' | 'save'>;
      executions: Pick<ExecutionService, 'requestChanges'>;
    },
  ) {}

  async approve(taskId: string) {
    const task = await this.dependencies.tasks.getById(taskId);
    if (!task) throw new ReviewServiceError(404, 'task_not_found', 'Task not found');
    const transition = transitionTask(task, { type: 'approve_review' });
    if (!transition.ok)
      throw new ReviewServiceError(409, 'task_not_in_review', transition.error.message);
    return this.dependencies.tasks.save(transition.value);
  }

  async requestChanges(
    taskId: string,
    input: { feedback: string; model?: { providerId: string; modelId: string; variant?: string } },
  ) {
    if (!input.feedback.trim())
      throw new ReviewServiceError(400, 'feedback_required', 'Feedback is required');
    try {
      return await this.dependencies.executions.requestChanges(taskId, input);
    } catch (error) {
      if (error instanceof Error && 'status' in error && 'code' in error) throw error;
      throw new ReviewServiceError(
        502,
        'request_changes_failed',
        'Could not start a follow-up execution',
      );
    }
  }
}
