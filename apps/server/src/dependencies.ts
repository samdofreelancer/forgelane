import type {
  EventRepository,
  ProjectLabelRepository,
  ProjectRepository,
  TaskRepository,
} from '@forgelane/database';
import type { AuthAdapter } from './auth/auth-adapter';
import type { EventBus } from './events/event-bus';
import type { HostEventIngestService } from './events/host-event-ingest.service';
import type { ApprovalService } from './modules/approvals/approval.service';
import type { ExecutionService } from './modules/executions/execution.service';
import type { ReviewService } from './modules/reviews/review.service';

export interface ServerDependencies {
  projects: Pick<ProjectRepository, 'list' | 'create' | 'getById' | 'delete'>;
  tasks: Pick<TaskRepository, 'create' | 'getById' | 'listByProject' | 'updateContent' | 'save'>;
  labels: Pick<ProjectLabelRepository, 'listByProject' | 'create' | 'update' | 'delete'>;
  events: Pick<EventRepository, 'listAfter'>;
  eventBus: EventBus;
  hostAuth: AuthAdapter;
  hostEventIngest: HostEventIngestService;
  executionService: ExecutionService;
  approvalService: ApprovalService;
  reviewService: ReviewService;
}
