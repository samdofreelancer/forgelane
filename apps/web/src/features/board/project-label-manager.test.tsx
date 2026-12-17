// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectLabel } from '../../lib/api-client';
import { ProjectLabelManager } from './project-label-manager';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const projectId = '11111111-1111-4111-8111-111111111111';
const label: ProjectLabel = {
  id: '22222222-2222-4222-8222-222222222222',
  projectId,
  name: 'Bug',
  color: '#d94b4b',
};

describe('project label manager', () => {
  it('creates a project label and refreshes the board metadata', async () => {
    const onChanged = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(label), { status: 201 })),
    );
    render(
      <ProjectLabelManager
        projectId={projectId}
        labels={[]}
        onChanged={onChanged}
        onClose={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('New label'), { target: { value: 'Bug' } });
    fireEvent.click(screen.getByRole('button', { name: /add label/i }));
    expect(await screen.findByRole('heading', { name: 'Manage labels' })).toBeTruthy();
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it('requires confirmation before deleting a label', async () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal('confirm', confirm);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ProjectLabelManager
        projectId={projectId}
        labels={[label]}
        onChanged={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('Tasks and their other labels will be kept'),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
