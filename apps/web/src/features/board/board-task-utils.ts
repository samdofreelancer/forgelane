import type { Task } from '../../lib/api-client';

export interface BoardFilters {
  search: string;
  labelIds: string[];
  labelMatch: 'any' | 'all';
  dueDate: 'all' | 'overdue' | 'soon' | 'none';
}

export type DueDateState = 'none' | 'overdue' | 'soon' | 'upcoming';
export type BoardSort = 'default' | 'title' | 'due-date' | 'updated';

export function getLocalDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDueDateState(dueDate: string | null, today: string): DueDateState {
  if (!dueDate) return 'none';
  if (dueDate < today) return 'overdue';
  const todayDate = new Date(`${today}T00:00:00`);
  todayDate.setDate(todayDate.getDate() + 7);
  const end = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;
  return dueDate <= end ? 'soon' : 'upcoming';
}

export function filterBoardTasks(tasks: Task[], filters: BoardFilters, today: string): Task[] {
  const query = filters.search.trim().toLocaleLowerCase();
  return tasks.filter((task) => {
    if (query && !`${task.title}\n${task.description ?? ''}`.toLocaleLowerCase().includes(query))
      return false;
    if (filters.labelIds.length > 0) {
      const taskLabelIds = new Set(task.labels.map((label) => label.id));
      const matches = filters.labelIds.map((id) => taskLabelIds.has(id));
      if (
        filters.labelMatch === 'all'
          ? matches.some((match) => !match)
          : matches.every((match) => !match)
      )
        return false;
    }
    const dueState = getDueDateState(task.dueDate, today);
    if (filters.dueDate === 'overdue' && dueState !== 'overdue') return false;
    if (filters.dueDate === 'soon' && dueState !== 'soon') return false;
    if (filters.dueDate === 'none' && dueState !== 'none') return false;
    return true;
  });
}

export function sortBoardTasks(tasks: Task[], sort: BoardSort): Task[] {
  const result = [...tasks];
  if (sort === 'title') result.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === 'updated') result.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  if (sort === 'due-date')
    result.sort((a, b) => {
      if (!a.dueDate) return b.dueDate ? 1 : 0;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    });
  return result;
}
