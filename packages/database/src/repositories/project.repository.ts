import type { Project } from '@forgelane/domain';
import { asc, eq } from 'drizzle-orm';
import type { Database } from '../client';
import { projects } from '../schema';

export interface CreateProjectInput {
  name: string;
  workspaceId: string | null;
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
}
