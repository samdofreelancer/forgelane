// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
});
