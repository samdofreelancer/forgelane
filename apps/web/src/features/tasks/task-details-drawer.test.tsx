// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectLabel, Task } from '../../lib/api-client';
import { TaskDetailsDrawer } from './task-details-drawer';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const projectId = '11111111-1111-4111-8111-111111111111';
const task: Task = {
  id: '22222222-2222-4222-8222-222222222222',
  projectId,
  title: 'Old title',
  description: 'Old description',
  checklist: [
    { id: '33333333-3333-4333-8333-333333333333', text: 'Write tests', completed: false },
  ],
  labels: [],
  dueDate: null,
  status: 'open',
  currentExecutionId: null,
  createdAt: new Date('2026-12-01'),
  updatedAt: new Date('2026-12-01'),
};
const labels: ProjectLabel[] = [
  { id: '44444444-4444-4444-8444-444444444444', projectId, name: 'Bug', color: '#d94b4b' },
];

describe('task details drawer', () => {
  it('submits title, description, checklist, labels and due date through task PATCH', async () => {
    const updated = {
      ...task,
      title: 'Updated title',
      description: 'New description',
      dueDate: '2026-12-24',
      labels,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(updated), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    render(<TaskDetailsDrawer task={task} labels={labels} onClose={vi.fn()} onSaved={onSaved} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Updated title' } });
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'New description' },
    });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-12-24' } });
    fireEvent.click(screen.getByLabelText('Bug'));
    fireEvent.click(screen.getByLabelText('Write tests'));
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    expect(await screen.findByRole('link', { name: /open task workspace/i })).toBeTruthy();
    const requestOptions = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(JSON.parse(String(requestOptions?.body))).toEqual({
      title: 'Updated title',
      description: 'New description',
      dueDate: '2026-12-24',
      labelIds: [labels[0]?.id],
      checklist: [{ id: task.checklist[0]?.id, text: 'Write tests', completed: true }],
    });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updated title' }));
  });

  it('clears an existing due date and persists null through the task update API', async () => {
    const taskWithDueDate = { ...task, dueDate: '2026-12-25' };
    const updated = { ...taskWithDueDate, dueDate: null };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(updated), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    render(
      <TaskDetailsDrawer task={taskWithDueDate} labels={[]} onClose={vi.fn()} onSaved={onSaved} />,
    );

    expect((screen.getByLabelText('Due date') as HTMLInputElement).value).toBe('2026-12-25');
    fireEvent.click(screen.getByRole('button', { name: 'Clear date' }));
    expect((screen.getByLabelText('Due date') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('No due date set')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ dueDate: null })),
    );
    const requestOptions = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(JSON.parse(String(requestOptions?.body))).toMatchObject({ dueDate: null });
  });

  it('closes on Escape and keeps the full task workspace link available', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const onClose = vi.fn();
    render(<TaskDetailsDrawer task={task} labels={[]} onClose={onClose} onSaved={vi.fn()} />);
    expect(screen.getByRole('link', { name: /open task workspace/i }).getAttribute('href')).toBe(
      `/tasks/${task.id}`,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retains unsaved edits after a failed PATCH and permits retry', async () => {
    const updated = { ...task, title: 'Retry saved title' };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Write failed' }), { status: 500 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(updated), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    render(<TaskDetailsDrawer task={task} labels={labels} onClose={vi.fn()} onSaved={onSaved} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Retry saved title' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    expect((await screen.findByRole('alert')).textContent).toContain('Write failed');
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Retry saved title');
    expect(onSaved).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ title: 'Retry saved title' })),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not PATCH when the user cancels unsaved edits', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const onClose = vi.fn();
    render(<TaskDetailsDrawer task={task} labels={labels} onClose={onClose} onSaved={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Discard this title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('disables Save while the PATCH request is pending', async () => {
    let resolveRequest!: (response: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<TaskDetailsDrawer task={task} labels={labels} onClose={vi.fn()} onSaved={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect((screen.getByRole('button', { name: /saving/i }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    resolveRequest(new Response(JSON.stringify(task), { status: 200 }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  });

  it('traps keyboard focus, closes on Escape and restores focus to the opener', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const { unmount } = render(
      <TaskDetailsDrawer task={task} labels={[]} onClose={onClose} onSaved={vi.fn()} />,
    );
    const closeButton = screen.getByRole('button', { name: 'Close task details' });
    expect(document.activeElement).toBe(closeButton);
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /save/i }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
