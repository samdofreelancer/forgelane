import type { Task, TaskChecklistItem } from '@forgelane/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../client';
import { projectLabels, taskLabels, tasks } from '../schema';

export class TaskLabelScopeError extends Error {
  constructor() {
    super('One or more labels do not belong to this task project');
    this.name = 'TaskLabelScopeError';
  }
}

export interface CreateTaskInput {
  projectId: string;
  title: string;
  description?: string;
}

export interface UpdateTaskContentInput {
  title?: string;
  description?: string | null;
  checklist?: TaskChecklistItem[];
  dueDate?: string | null;
  labelIds?: string[];
}

export class TaskRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateTaskInput): Promise<Task> {
    const [task] = await this.db.insert(tasks).values(input).returning();
    if (!task) throw new Error('Task insert returned no row');
    return { ...task, labels: [], dueDate: task.dueDate ?? null };
  }

  async getById(id: string): Promise<Task | null> {
    const [task] = await this.db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
    if (!task) return null;
    return (await this.attachLabels([task]))[0] ?? null;
  }

  async listByProject(projectId: string): Promise<Task[]> {
    const rows = await this.db
      .select()
      .from(tasks)
      .where(eq(tasks.projectId, projectId))
      .orderBy(asc(tasks.createdAt), asc(tasks.id));
    return this.attachLabels(rows);
  }

  async save(task: Task): Promise<Task> {
    const [saved] = await this.db
      .update(tasks)
      .set({
        title: task.title,
        description: task.description ?? null,
        checklist: task.checklist ?? [],
        dueDate: task.dueDate,
        status: task.status,
        currentExecutionId: task.currentExecutionId,
        updatedAt: task.updatedAt,
      })
      .where(eq(tasks.id, task.id))
      .returning();

    if (!saved) throw new Error('Task not found');
    const [enriched] = await this.attachLabels([saved]);
    if (!enriched) throw new Error('Task metadata could not be loaded');
    return enriched;
  }

  async updateContent(id: string, input: UpdateTaskContentInput): Promise<Task | null> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx.select().from(tasks).where(eq(tasks.id, id)).limit(1);
      if (!current) return null;
      if (input.labelIds !== undefined) {
        const uniqueIds = [...new Set(input.labelIds)];
        const scoped =
          uniqueIds.length === 0
            ? []
            : await tx
                .select({ id: projectLabels.id })
                .from(projectLabels)
                .where(
                  and(
                    eq(projectLabels.projectId, current.projectId),
                    inArray(projectLabels.id, uniqueIds),
                  ),
                );
        if (scoped.length !== uniqueIds.length) throw new TaskLabelScopeError();
        await tx.delete(taskLabels).where(eq(taskLabels.taskId, id));
        if (uniqueIds.length > 0) {
          await tx.insert(taskLabels).values(uniqueIds.map((labelId) => ({ taskId: id, labelId })));
        }
      }
      const [saved] = await tx
        .update(tasks)
        .set({
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.checklist === undefined ? {} : { checklist: input.checklist }),
          ...(input.dueDate === undefined ? {} : { dueDate: input.dueDate }),
          updatedAt: new Date(),
        })
        .where(eq(tasks.id, id))
        .returning();
      return saved ? ((await this.attachLabels([saved], tx))[0] ?? null) : null;
    });
  }

  private async attachLabels<T extends (typeof tasks)['$inferSelect']>(
    rows: T[],
    db: Database = this.db,
  ): Promise<
    Array<T & { labels: Array<typeof projectLabels.$inferSelect>; dueDate: string | null }>
  > {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const associations = await db
      .select({ taskId: taskLabels.taskId, label: projectLabels })
      .from(taskLabels)
      .innerJoin(projectLabels, eq(taskLabels.labelId, projectLabels.id))
      .where(inArray(taskLabels.taskId, ids));
    const byTask = new Map<string, Array<typeof projectLabels.$inferSelect>>();
    for (const association of associations) {
      const list = byTask.get(association.taskId) ?? [];
      list.push(association.label);
      byTask.set(association.taskId, list);
    }
    return rows.map((row) => ({
      ...row,
      labels: byTask.get(row.id) ?? [],
      dueDate: row.dueDate ?? null,
    }));
  }
}
