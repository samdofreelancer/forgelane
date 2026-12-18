// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TaskCreateDialog } from './task-create-dialog';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('task creation dialog', () => {
  it('creates an Open task and reports success to the caller', async () => {
    const onCreated = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id: '22222222-2222-4222-8222-222222222222',
            projectId: '11111111-1111-4111-8111-111111111111',
            title: 'Implement board',
            description: null,
            status: 'open',
            currentExecutionId: null,
            createdAt: '2026-12-05T00:00:00.000Z',
            updatedAt: '2026-12-05T00:00:00.000Z',
          }),
          { status: 201 },
        ),
      ),
    );

    render(
      <TaskCreateDialog
        projectId="11111111-1111-4111-8111-111111111111"
        onCreated={onCreated}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/task title/i), {
      target: { value: 'Implement board' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create task/i }));

    expect(await screen.findByText(/task created/i)).toBeTruthy();
    expect(onCreated).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Implement board',
        status: 'open',
      }),
    );
  });

  it('keeps entered values and exposes a retryable error when the API rejects the create', async () => {
    const onCreated = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Server unavailable' }), { status: 500 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '22222222-2222-4222-8222-222222222222',
            projectId: '11111111-1111-4111-8111-111111111111',
            title: 'Retry this task',
            description: 'Keep this context',
            status: 'open',
            currentExecutionId: null,
            createdAt: '2026-12-05T00:00:00.000Z',
            updatedAt: '2026-12-05T00:00:00.000Z',
          }),
          { status: 201 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    render(
      <TaskCreateDialog
        projectId="11111111-1111-4111-8111-111111111111"
        onCreated={onCreated}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/task title/i), {
      target: { value: 'Retry this task' },
    });
    fireEvent.change(screen.getByLabelText(/description/i), {
      target: { value: 'Keep this context' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create task/i }));

    expect((await screen.findByRole('alert')).textContent).toContain('Server unavailable');
    expect((screen.getByLabelText(/task title/i) as HTMLInputElement).value).toBe(
      'Retry this task',
    );
    expect((screen.getByLabelText(/description/i) as HTMLTextAreaElement).value).toBe(
      'Keep this context',
    );
    expect(onCreated).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /create task/i }));
    await waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ status: 'open' })),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry or claim success when the create transport outcome is unknown', async () => {
    const onCreated = vi.fn();
    const onClose = vi.fn();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <TaskCreateDialog
        projectId="11111111-1111-4111-8111-111111111111"
        onCreated={onCreated}
        onClose={onClose}
      />,
    );

    fireEvent.change(screen.getByLabelText(/task title/i), { target: { value: 'Maybe created' } });
    fireEvent.click(screen.getByRole('button', { name: /create task/i }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/couldn't confirm whether.*created/i);
    expect(alert.textContent).toMatch(/refresh the board/i);
    expect((screen.getByLabelText(/task title/i) as HTMLInputElement).value).toBe('Maybe created');
    expect(screen.queryByText(/task created successfully/i)).toBeNull();
    expect(
      (screen.getByRole('button', { name: /create task/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onCreated).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes on Escape and restores focus to the opener', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const { unmount } = render(
      <TaskCreateDialog
        projectId="11111111-1111-4111-8111-111111111111"
        onCreated={vi.fn()}
        onClose={onClose}
      />,
    );
    expect(document.activeElement).toBe(screen.getByLabelText(/task title/i));
    fireEvent.change(screen.getByLabelText(/task title/i), { target: { value: 'Focus test' } });
    (screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement).focus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /create task/i }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('renders in a top-level portal and closes when the backdrop is clicked', () => {
    const onClose = vi.fn();
    render(
      <TaskCreateDialog
        projectId="11111111-1111-4111-8111-111111111111"
        onCreated={vi.fn()}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Create task' });
    const backdrop = dialog.parentElement;
    expect(backdrop?.parentElement).toBe(document.body);
    expect(backdrop?.className).toContain('task-create-backdrop');
    if (!backdrop) throw new Error('Expected the dialog backdrop to exist');
    fireEvent.mouseDown(backdrop, { target: backdrop });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('creates the task with Ctrl or Cmd + Enter and shows the shortcut hint', async () => {
    const onCreated = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id: '22222222-2222-4222-8222-222222222222',
            projectId: '11111111-1111-4111-8111-111111111111',
            title: 'Keyboard-created task',
            description: null,
            status: 'open',
            currentExecutionId: null,
            createdAt: '2026-12-05T00:00:00.000Z',
            updatedAt: '2026-12-05T00:00:00.000Z',
          }),
          { status: 201 },
        ),
      ),
    );
    render(
      <TaskCreateDialog
        projectId="11111111-1111-4111-8111-111111111111"
        onCreated={onCreated}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/task title/i), {
      target: { value: 'Keyboard-created task' },
    });
    expect(screen.getByText(/ctrl\/cmd \+ enter to create/i)).toBeTruthy();
    expect(screen.getByLabelText(/description/i).className).toContain('task-create-description');
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });

    expect(await screen.findByText(/task created successfully/i)).toBeTruthy();
    expect(onCreated).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Keyboard-created task', status: 'open' }),
    );
  });
});
