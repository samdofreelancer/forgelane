import type { DomainError, Result } from '../result';
import type { Task } from './task';

export type TaskCommand =
  | { type: 'start_execution'; executionId: string }
  | { type: 'agent_completed' }
  | { type: 'agent_stopped' }
  | { type: 'approve_review' }
  | { type: 'request_changes'; executionId?: string }
  | { type: 'set_monitoring' }
  | { type: 'monitoring_completed' };

function invalidTransition(task: Task, command: TaskCommand): Result<Task, DomainError> {
  return {
    ok: false,
    error: {
      code: 'INVALID_TRANSITION',
      message: `Cannot apply ${command.type} while task is ${task.status}`,
    },
  };
}

export function transitionTask(
  task: Task,
  command: TaskCommand,
  occurredAt: Date = new Date(),
): Result<Task, DomainError> {
  let status = task.status;
  let currentExecutionId = task.currentExecutionId;

  switch (command.type) {
    case 'start_execution':
      if (task.status !== 'open' || command.executionId.trim().length === 0) {
        return invalidTransition(task, command);
      }
      status = 'in_progress';
      currentExecutionId = command.executionId;
      break;

    case 'agent_completed':
    case 'agent_stopped':
      if (task.status !== 'in_progress' || !task.currentExecutionId) {
        return invalidTransition(task, command);
      }
      status = 'review';
      break;

    case 'approve_review':
      if (task.status !== 'review') return invalidTransition(task, command);
      status = 'done';
      break;

    case 'request_changes':
      if (task.status !== 'review' || !task.currentExecutionId) {
        return invalidTransition(task, command);
      }
      status = 'in_progress';
      if (command.executionId) currentExecutionId = command.executionId;
      break;

    case 'set_monitoring':
      if (task.status !== 'in_progress' && task.status !== 'review') {
        return invalidTransition(task, command);
      }
      status = 'monitoring';
      break;

    case 'monitoring_completed':
      if (task.status !== 'monitoring') return invalidTransition(task, command);
      status = 'review';
      break;

    default: {
      const exhaustive: never = command;
      return exhaustive;
    }
  }

  return {
    ok: true,
    value: {
      ...task,
      status,
      currentExecutionId,
      updatedAt: occurredAt,
    },
  };
}
