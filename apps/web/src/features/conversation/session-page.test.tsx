// @vitest-environment happy-dom

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalCard } from './session-page';

describe('ApprovalCard', () => {
  it('renders provider-native form options and submits answers using the provider field key', () => {
    const onResolve = vi.fn();
    render(
      <ApprovalCard
        approval={{
          id: 'approval-1',
          kind: 'decision',
          title: 'Questions',
          createdAt: new Date().toISOString(),
          payload: {
            data: {
              form: {
                id: 'form-1',
                sessionID: 'session-1',
                title: 'Questions',
                fields: [
                  {
                    key: 'q0',
                    title: 'Choose option',
                    type: 'string',
                    required: true,
                    options: [
                      { value: 'Option A', label: 'Option A' },
                      { value: 'Option B', label: 'Option B' },
                    ],
                  },
                ],
              },
            },
          },
        }}
        pending={false}
        onResolve={onResolve}
      />,
    );

    expect(screen.getByText('Option A')).toBeTruthy();
    expect(screen.getByText('Option B')).toBeTruthy();
    const choice = screen.getByRole('radio', { name: 'Option B' });
    fireEvent.click(choice);
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));

    expect(onResolve).toHaveBeenCalledWith({
      kind: 'decision',
      answer: { q0: 'Option B' },
    });
  });
});
