import type { Task, TaskChecklistItem } from '@forgelane/domain';
import { asc, eq } from 'drizzle-orm';
import type { Database } from '../client';
import { tasks } from '../schema';

export interface CreateTaskInput {
  projectId: string;
  title: string;
  description?: string;
}

export interface UpdateTaskContentInput {
  title?: string;
  description?: string | null;
  checklist?: TaskChecklistItem[];
}

export class TaskRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateTaskInput): Promise<Task> {
    const [task] = await this.db.insert(tasks).values(input).returning();
    if (!task) throw new Error('Task insert returned no row');
    return task;
  }

  async getById(id: string): Promise<Task | null> {
    const [task] = await this.db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    return task ?? null;
  }

  async listByProject(projectId: string): Promise<Task[]> {
    return this.db
      .select()
      .from(tasks)
      .where(eq(tasks.projectId, projectId))
      .orderBy(asc(tasks.createdAt), asc(tasks.id));
  }

  async save(task: Task): Promise<Task> {
    const [saved] = await this.db
      .update(tasks)
      .set({
        title: task.title,
        description: task.description ?? null,
        checklist: task.checklist ?? [],
        status: task.status,
        currentExecutionId: task.currentExecutionId,
        updatedAt: task.updatedAt,
      })
      .where(eq(tasks.id, task.id))
      .returning();

    if (!saved) throw new Error('Task not found');
    return saved;
  }

  async updateContent(id: string, input: UpdateTaskContentInput): Promise<Task | null> {
    const [saved] = await this.db
      .update(tasks)
      .set({
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.checklist === undefined ? {} : { checklist: input.checklist }),
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, id))
      .returning();
    return saved ?? null;
  }
}
