import type { Project } from '@forgelane/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../client';
import { executions, projects, tasks } from '../schema';

export interface CreateProjectInput {
  name: string;
  workspaceId: string;
}

export class ProjectRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateProjectInput): Promise<Project> {
    const [project] = await this.db.insert(projects).values(input).returning();
    if (!project) throw new Error('Project insert returned no row');
    return project;
  }

  async list(): Promise<Project[]> {
    return this.db.select().from(projects).orderBy(asc(projects.createdAt), asc(projects.id));
  }

  async getById(id: string): Promise<Project | null> {
    const [project] = await this.db.select().from(projects).where(eq(projects.id, id)).limit(1);
    return project ?? null;
  }

  async delete(id: string): Promise<'deleted' | 'not_found' | 'active_execution'> {
    return this.db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, id))
        .for('update')
        .limit(1);
      if (!project) return 'not_found';
      const active = await tx
        .select({ id: executions.id })
        .from(executions)
        .innerJoin(tasks, eq(executions.taskId, tasks.id))
        .where(and(eq(tasks.projectId, id), inArray(executions.status, ['starting', 'running'])))
        .limit(1);
      if (active.length > 0) return 'active_execution';
      await tx.delete(projects).where(eq(projects.id, id));
      return 'deleted';
    });
  }
}
