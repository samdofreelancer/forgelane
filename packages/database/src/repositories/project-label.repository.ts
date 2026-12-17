import type { ProjectLabel } from '@forgelane/domain';
import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '../client';
import { projectLabels } from '../schema';

export class ProjectLabelConflictError extends Error {
  constructor() {
    super('A project label with this name already exists');
    this.name = 'ProjectLabelConflictError';
  }
}

export class ProjectLabelRepository {
  constructor(private readonly db: Database) {}

  async listByProject(projectId: string): Promise<ProjectLabel[]> {
    return this.db
      .select()
      .from(projectLabels)
      .where(eq(projectLabels.projectId, projectId))
      .orderBy(asc(projectLabels.name), asc(projectLabels.id));
  }

  async create(input: { projectId: string; name: string; color: string }): Promise<ProjectLabel> {
    try {
      const [label] = await this.db.insert(projectLabels).values(input).returning();
      if (!label) throw new Error('Project label insert returned no row');
      return label;
    } catch (error) {
      if (isUniqueViolation(error)) throw new ProjectLabelConflictError();
      throw error;
    }
  }

  async update(
    projectId: string,
    labelId: string,
    input: { name?: string; color?: string },
  ): Promise<ProjectLabel | null> {
    try {
      const [label] = await this.db
        .update(projectLabels)
        .set(input)
        .where(and(eq(projectLabels.projectId, projectId), eq(projectLabels.id, labelId)))
        .returning();
      return label ?? null;
    } catch (error) {
      if (isUniqueViolation(error)) throw new ProjectLabelConflictError();
      throw error;
    }
  }

  async delete(projectId: string, labelId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(projectLabels)
      .where(and(eq(projectLabels.projectId, projectId), eq(projectLabels.id, labelId)))
      .returning({ id: projectLabels.id });
    return deleted.length > 0;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}
