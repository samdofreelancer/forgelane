// @vitest-environment happy-dom

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalCard, TurnView } from './session-page';

describe('TurnView response metadata', () => {
  const turn = (status: 'streaming' | 'completed' | 'error') => ({
    id: 'assistant-1',
    role: 'assistant' as const,
    status,
    startedAt: 100,
    completedAt: 112,
    model: 'provider · model-x',
    parts: [{ id: 'text-1', type: 'text' as const, content: 'Finished response', rawEvents: [] }],
    rawEvents: [],
  });

  it.each(['streaming', 'error'] as const)(
    'hides copy and execution metadata while status is %s',
    (status) => {
      render(<TurnView turn={turn(status)} />);
      expect(screen.queryByRole('button', { name: 'Copy response' })).toBeNull();
      expect(screen.queryByText(/Total time/)).toBeNull();
      expect(screen.queryByText(/Model execute/)).toBeNull();
    },
  );

  it('shows copy and execution metadata after the response completes', () => {
    render(<TurnView turn={turn('completed')} />);
    expect(screen.getByRole('button', { name: 'Copy response' })).toBeTruthy();
    expect(screen.getByText('Total time · 12s')).toBeTruthy();
    expect(screen.getByText('provider · model-x')).toBeTruthy();
  });

  it('shows average output tokens per second only when provider usage is available', () => {
    render(
      <TurnView
        turn={{
          ...turn('completed'),
          rawEvents: [
            {
              id: 'message.updated',
              type: 'message.updated',
              occurredAt: 112,
              payload: { data: { info: { tokens: { output: 120 } } } },
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('10 tok/s')).toBeTruthy();
  });

  it('adds a navigable contents list for long responses with three or more sections', () => {
    render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'text-1',
              type: 'text',
              content:
                '## Overview\n\nIntro.\n\n## Threat models\n\nDetails.\n\n## Checklist\n\nDone.',
              rawEvents: [],
            },
          ],
        }}
      />,
    );

    const contents = screen.getByRole('navigation', { name: 'Response contents' });
    expect(contents.querySelectorAll('a')).toHaveLength(3);
    expect(document.getElementById('response-assistant-1-overview-1')).toBeTruthy();
    expect(document.getElementById('response-assistant-1-threat-models-1')).toBeTruthy();
    expect(document.getElementById('response-assistant-1-checklist-1')).toBeTruthy();
  });

  it('renders GFM task-list checkboxes inline, enabled, and clickable through their label', () => {
    const testTurn = {
      ...turn('completed'),
      parts: [
        {
          id: 'text-1',
          type: 'text' as const,
          content:
            '## Checklist nhanh cho Developer\n\n- [ ] Configure MCP\n- [x] Verify tools/list',
          rawEvents: [],
        },
      ],
    };
    const { container } = render(<TurnView turn={testTurn} />);
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(2);
    const firstCheckbox = checkboxes[0] as HTMLInputElement;
    const secondCheckbox = checkboxes[1] as HTMLInputElement;
    expect(firstCheckbox.disabled).toBe(false);
    expect(firstCheckbox.checked).toBe(false);
    expect(secondCheckbox.checked).toBe(true);
    expect(firstCheckbox.closest('li')?.className).toContain('task-list-item');
    expect(firstCheckbox.closest('ul')?.className).toContain('contains-task-list');

    const label = firstCheckbox.closest('label');
    expect(label).toBeTruthy();
    expect(label?.contains(firstCheckbox)).toBe(true);
    fireEvent.click(label as HTMLLabelElement);
    expect(firstCheckbox.checked).toBe(true);
  });

  it('preserves ordered and nested lists, inline formatting, tables, and fenced code', () => {
    const { container } = render(
      <TurnView
        turn={{
          ...turn('completed'),
          parts: [
            {
              id: 'text-1',
              type: 'text',
              content: [
                '1. **Configure** `opencode.json(c)`',
                '   - Set `cli.json` and `default_agent`',
                '   - Check the `model` setting',
                '   - Import `@opencode/client` from `src/client.ts`, then run `bun test`.',
                '2. Start `opencode service` and inspect `/mcps`',
                '3. Verify `stio` transport $\\rightarrow$ tools $\\leftrightarrow$ agent',
                '',
                '| V1 | V2 |',
                '| --- | --- |',
                '| Legacy | Current |',
                '',
                '```bash',
                'echo "$\\rightarrow$ stio"',
                '```',
              ].join('\n'),
              rawEvents: [],
            },
          ],
        }}
      />,
    );

    const orderedList = container.querySelector('.conversation-part > ol');
    expect(orderedList?.children).toHaveLength(3);
    expect(orderedList?.querySelector(':scope > li > ul')?.children).toHaveLength(3);
    expect(screen.getByText('Configure').tagName).toBe('STRONG');
    for (const value of [
      'opencode.json(c)',
      'cli.json',
      'default_agent',
      'model',
      'opencode service',
      '/mcps',
      '@opencode/client',
      'src/client.ts',
      'bun test',
    ]) {
      expect(screen.getByText(value).tagName).toBe('CODE');
    }
    expect(screen.getByText('@opencode/client').parentElement?.textContent).toContain(
      '@opencode/client from',
    );
    const thirdItem = orderedList?.children[2] as HTMLElement;
    expect(thirdItem.textContent).toContain('stdio');
    expect(thirdItem.textContent).toContain('→');
    expect(thirdItem.textContent).toContain('↔');
    expect(screen.getByText('stdio').tagName).toBe('CODE');
    expect(container.querySelector('.markdown-table-scroll table tbody tr td')?.textContent).toBe(
      'Legacy',
    );
    expect(container.querySelector('pre code.language-bash')?.textContent).toContain(
      '$\\rightarrow$ stdio',
    );
  });
});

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
    const submit = screen.getByRole('button', { name: 'Submit answer' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    const choice = screen.getByRole('radio', { name: 'Option B' });
    fireEvent.click(choice);
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);

    expect(onResolve).toHaveBeenCalledWith({
      kind: 'decision',
      answer: { q0: 'Option B' },
    });
  });
});
