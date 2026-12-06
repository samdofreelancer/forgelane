import type { EventRepository, ProjectRepository, TaskRepository } from '@forgelane/database';
import type { AuthAdapter } from './auth/auth-adapter';
import type { TailscaleAuthConfig } from './auth/tailscale-auth';
import type { EventBus } from './events/event-bus';
import type { HostEventIngestService } from './events/host-event-ingest.service';
import type { ApprovalService } from './modules/approvals/approval.service';
import type { ExecutionService } from './modules/executions/execution.service';
import type { ReviewService } from './modules/reviews/review.service';

export interface ServerDependencies {
  projects: Pick<ProjectRepository, 'list' | 'create' | 'getById'>;
  tasks: Pick<TaskRepository, 'create' | 'getById' | 'listByProject'>;
  events: Pick<EventRepository, 'listAfter'>;
  eventBus: EventBus;
  auth: AuthAdapter;
  tailscaleAuth?: TailscaleAuthConfig;
  hostAuth: AuthAdapter;
  hostEventIngest: HostEventIngestService;
  executionService: ExecutionService;
  approvalService: ApprovalService;
  reviewService: ReviewService;
}
