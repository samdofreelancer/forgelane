import type { ProviderEvent } from '@forgelane/agent-core';

export type ConversationRole = 'user' | 'assistant' | 'system';
export type ConversationTurnStatus = 'streaming' | 'completed' | 'error';
export type ConversationPartType = 'text' | 'reasoning' | 'tool' | 'other';

export interface ConversationPart {
  id: string;
  type: ConversationPartType;
  content?: string;
  toolName?: string;
  toolState?: string;
  input?: unknown;
  output?: unknown;
  rawEvents: ProviderEvent[];
}

export interface ConversationTurn {
  id: string;
  role: ConversationRole;
  status: ConversationTurnStatus;
  startedAt?: number;
  completedAt?: number;
  model?: string;
  parts: ConversationPart[];
  rawEvents: ProviderEvent[];
}

interface RawPayload {
  data?: unknown;
}
interface RawData {
  info?: unknown;
  part?: unknown;
  item?: unknown;
  inboxID?: unknown;
  assistantMessageID?: unknown;
  ordinal?: unknown;
  text?: unknown;
  name?: unknown;
  id?: unknown;
  input?: unknown;
  content?: unknown;
  messageID?: unknown;
  messageId?: unknown;
  partID?: unknown;
  partId?: unknown;
  field?: unknown;
  delta?: unknown;
  model?: unknown;
}
interface RawInfo {
  id?: unknown;
  role?: unknown;
  parentID?: unknown;
  time?: unknown;
  model?: unknown;
}

function modelLabel(value: unknown): string | undefined {
  const model = record(value);
  const modelId =
    stringValue(Reflect.get(model, 'modelID')) ?? stringValue(Reflect.get(model, 'id'));
  const providerId =
    stringValue(Reflect.get(model, 'providerID')) ?? stringValue(Reflect.get(model, 'providerId'));
  if (!modelId) return undefined;
  return providerId ? `${providerId} · ${modelId}` : modelId;
}
interface RawPart {
  id?: unknown;
  messageID?: unknown;
  messageId?: unknown;
  type?: unknown;
  text?: unknown;
  content?: unknown;
  tool?: unknown;
  name?: unknown;
  state?: unknown;
}
interface RawState {
  status?: unknown;
  input?: unknown;
  output?: unknown;
}
interface IndexedEvent {
  event: ProviderEvent;
  index: number;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function eventData(event: ProviderEvent): RawData {
  const payload = record(event.payload) as RawPayload;
  return record(payload.data) as RawData;
}

function messageInfo(event: ProviderEvent): RawInfo {
  return record(eventData(event).info) as RawInfo;
}

function messageId(event: ProviderEvent): string | undefined {
  const data = eventData(event);
  const info = record(data.info) as RawInfo;
  const part = record(data.part) as RawPart;
  return (
    stringValue(info.id) ??
    stringValue(part.messageID) ??
    stringValue(part.messageId) ??
    stringValue(data.messageID) ??
    stringValue(data.messageId)
  );
}

function roleFor(event: ProviderEvent): ConversationRole {
  const role = messageInfo(event).role;
  return role === 'user' || role === 'system' ? role : 'assistant';
}

function partType(value: unknown): ConversationPartType {
  if (value === 'text' || value === 'reasoning' || value === 'tool') return value;
  return 'other';
}

export function groupProviderEvents(input: readonly ProviderEvent[]): ConversationTurn[] {
  const seen = new Set<string>();
  const ordered: IndexedEvent[] = input
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => {
      if (!event.id) return true;
      if (seen.has(event.id)) return false;
      seen.add(event.id);
      return true;
    })
    .sort((left, right) => {
      const leftTime = left.event.occurredAt ?? Number.MAX_SAFE_INTEGER;
      const rightTime = right.event.occurredAt ?? Number.MAX_SAFE_INTEGER;
      return leftTime - rightTime || left.index - right.index;
    });

  const turns = new Map<string, ConversationTurn>();
  const messageTurnKeys = new Map<string, string>();
  let fallbackIndex = 0;
  let activeAssistantTurnKey: string | undefined;

  const ensureTurn = (
    id: string,
    role: ConversationRole,
    occurredAt?: number,
  ): ConversationTurn => {
    const existing = turns.get(id);
    if (existing) {
      if (existing.startedAt === undefined && occurredAt !== undefined)
        existing.startedAt = occurredAt;
      return existing;
    }
    const turn: ConversationTurn = {
      id,
      role,
      status: 'streaming',
      ...(occurredAt === undefined ? {} : { startedAt: occurredAt }),
      parts: [],
      rawEvents: [],
    };
    turns.set(id, turn);
    return turn;
  };

  const mergeTurn = (sourceKey: string, targetKey: string): void => {
    if (sourceKey === targetKey) return;
    const source = turns.get(sourceKey);
    if (!source) return;
    const target = turns.get(targetKey);
    if (!target) {
      source.id = targetKey;
      turns.delete(sourceKey);
      turns.set(targetKey, source);
      return;
    }
    for (const part of source.parts) {
      const existing = target.parts.find((item) => item.id === part.id);
      if (existing) {
        existing.rawEvents.push(...part.rawEvents);
        if (part.content !== undefined) existing.content = (existing.content ?? '') + part.content;
      } else {
        target.parts.push(part);
      }
    }
    target.rawEvents.push(...source.rawEvents);
    if (source.startedAt !== undefined) {
      target.startedAt = Math.min(target.startedAt ?? source.startedAt, source.startedAt);
    }
    if (source.status !== 'streaming') {
      target.status = source.status;
      if (source.completedAt !== undefined) target.completedAt = source.completedAt;
    }
    turns.delete(sourceKey);
  };

  const ensurePart = (
    turn: ConversationTurn,
    id: string,
    type: ConversationPartType,
  ): ConversationPart => {
    const existing = turn.parts.find((part) => part.id === id);
    if (existing) return existing;
    const part: ConversationPart = { id, type, rawEvents: [] };
    turn.parts.push(part);
    return part;
  };

  for (const { event } of ordered) {
    const data = eventData(event);

    // OpenCode 2.x emits session-scoped events rather than the legacy
    // message.updated / message.part.updated event family.
    if (event.type === 'session.inbox.enqueued') {
      const item = record(data.item);
      const payload = record(Reflect.get(item, 'payload'));
      const inboxId = stringValue(data.inboxID) ?? event.id ?? `inbox-${fallbackIndex++}`;
      const text = stringValue(Reflect.get(payload, 'text'));
      const turn = ensureTurn(`user:${inboxId}`, 'user', event.occurredAt);
      turn.status = 'completed';
      turn.rawEvents.push(event);
      if (text) {
        const part = ensurePart(turn, `user-text:${inboxId}`, 'text');
        part.content = text;
        part.rawEvents.push(event);
      }
      activeAssistantTurnKey = `assistant-turn:${inboxId}`;
      continue;
    }

    if (event.type === 'session.step.started' || event.type === 'session.text.started') {
      const assistantId = stringValue(data.assistantMessageID);
      const turnKey = activeAssistantTurnKey ?? `assistant:${assistantId ?? event.id}`;
      const turn = ensureTurn(turnKey, 'assistant', event.occurredAt);
      const model = modelLabel(data.model);
      if (model) turn.model = model;
      turn.rawEvents.push(event);
      continue;
    }

    if (event.type === 'session.text.delta' || event.type === 'session.text.ended') {
      const assistantId = stringValue(data.assistantMessageID);
      const turnKey = activeAssistantTurnKey ?? `assistant:${assistantId ?? event.id}`;
      const turn = ensureTurn(turnKey, 'assistant', event.occurredAt);
      turn.rawEvents.push(event);
      const ordinal = typeof data.ordinal === 'number' ? data.ordinal : 0;
      const part = ensurePart(turn, `text:${ordinal}`, 'text');
      part.rawEvents.push(event);
      if (event.type === 'session.text.ended') {
        const finalText = stringValue(data.text);
        if (finalText !== undefined) part.content = finalText;
      } else {
        const delta = stringValue(data.delta);
        if (delta !== undefined) part.content = (part.content ?? '') + delta;
      }
      continue;
    }

    if (event.type === 'session.reasoning.ended') {
      const assistantId = stringValue(data.assistantMessageID);
      const turnKey = activeAssistantTurnKey ?? `assistant:${assistantId ?? event.id}`;
      const turn = ensureTurn(turnKey, 'assistant', event.occurredAt);
      turn.rawEvents.push(event);
      const text = stringValue(data.text);
      if (text) {
        const ordinal = typeof data.ordinal === 'number' ? data.ordinal : 0;
        const part = ensurePart(turn, `reasoning:${ordinal}`, 'reasoning');
        part.content = text;
        part.rawEvents.push(event);
      }
      continue;
    }

    if (
      event.type === 'session.tool.input.started' ||
      event.type === 'session.tool.input.ended' ||
      event.type === 'session.tool.called' ||
      event.type === 'session.tool.success' ||
      event.type === 'session.tool.failed'
    ) {
      const assistantId = stringValue(data.assistantMessageID);
      const turnKey = activeAssistantTurnKey ?? `assistant:${assistantId ?? event.id}`;
      const turn = ensureTurn(turnKey, 'assistant', event.occurredAt);
      turn.rawEvents.push(event);
      const callId = stringValue(data.id) ?? event.id ?? `tool-${fallbackIndex++}`;
      const part = ensurePart(turn, `tool:${callId}`, 'tool');
      part.rawEvents.push(event);
      const name = stringValue(data.name);
      if (name) part.toolName = name;
      const input = data.input;
      if (input !== undefined) part.input = input;
      const text = stringValue(data.text);
      if (text) part.content = text;
      const content = data.content;
      if (content !== undefined) part.output = content;
      if (event.type === 'session.tool.input.started') part.toolState = 'Preparing';
      if (event.type === 'session.tool.input.ended') part.toolState = 'Ready';
      if (event.type === 'session.tool.called') part.toolState = 'Running';
      if (event.type === 'session.tool.success') part.toolState = 'Completed';
      if (event.type === 'session.tool.failed') part.toolState = 'Failed';
      continue;
    }

    if (
      event.type === 'session.execution.succeeded' ||
      event.type === 'session.execution.failed' ||
      event.type === 'session.execution.interrupted'
    ) {
      for (const turn of turns.values()) {
        if (turn.role !== 'assistant') continue;
        turn.status = event.type === 'session.execution.succeeded' ? 'completed' : 'error';
        if (event.occurredAt !== undefined) turn.completedAt = event.occurredAt;
        turn.rawEvents.push(event);
      }
      continue;
    }

    if (event.type === 'session.idle') {
      for (const turn of turns.values()) {
        if (turn.role === 'assistant' && turn.status === 'streaming') {
          turn.status = 'completed';
          if (event.occurredAt !== undefined) turn.completedAt = event.occurredAt;
          turn.rawEvents.push(event);
        }
      }
      continue;
    }

    if (event.type === 'session.error') {
      for (const turn of Array.from(turns.values()).reverse()) {
        if (turn.role === 'assistant' && turn.status === 'streaming') {
          turn.status = 'error';
          if (event.occurredAt !== undefined) turn.completedAt = event.occurredAt;
          turn.rawEvents.push(event);
          break;
        }
      }
      continue;
    }

    const providerMessageId = messageId(event);
    const info = messageInfo(event);
    const role = roleFor(event);
    let turnKey: string;

    if (event.type === 'message.updated' && providerMessageId) {
      const parentId = role === 'assistant' ? stringValue(info.parentID) : undefined;
      if (role === 'user') activeAssistantTurnKey = undefined;
      turnKey =
        role === 'assistant'
          ? parentId
            ? `assistant-turn:${parentId}`
            : (activeAssistantTurnKey ?? providerMessageId)
          : providerMessageId;
      if (role === 'assistant') activeAssistantTurnKey = turnKey;
      const previousKey = messageTurnKeys.get(providerMessageId);
      if (previousKey && previousKey !== turnKey) mergeTurn(previousKey, turnKey);
      messageTurnKeys.set(providerMessageId, turnKey);
    } else if (providerMessageId) {
      turnKey = messageTurnKeys.get(providerMessageId) ?? providerMessageId;
    } else {
      turnKey = `event:${event.id ?? fallbackIndex++}`;
    }

    const turn = ensureTurn(turnKey, role, event.occurredAt);
    if (role === 'assistant') {
      const model = modelLabel(info.model) ?? modelLabel(data.model);
      if (model) turn.model = model;
    }
    turn.rawEvents.push(event);

    if (event.type === 'message.updated') {
      const time = record(info.time);
      const completed = Reflect.get(time, 'completed');
      const end = Reflect.get(time, 'end');
      const completedAt =
        typeof completed === 'number' ? completed : typeof end === 'number' ? end : undefined;
      if (completedAt !== undefined) {
        turn.status = 'completed';
        turn.completedAt = completedAt;
      }
      continue;
    }

    if (event.type === 'message.part.updated') {
      const partData = record(eventData(event).part) as RawPart;
      const partId = stringValue(partData.id) ?? event.id ?? `part-${fallbackIndex++}`;
      const part = ensurePart(turn, partId, partType(partData.type));
      part.rawEvents.push(event);
      const content = stringValue(partData.text) ?? stringValue(partData.content);
      if (content !== undefined) part.content = content;
      const tool = stringValue(partData.tool) ?? stringValue(partData.name);
      if (tool) part.toolName = tool;
      const state = record(partData.state) as RawState;
      if (typeof state.status === 'string') part.toolState = state.status;
      if ('input' in state) part.input = state.input;
      if ('output' in state) part.output = state.output;
      continue;
    }

    if (event.type === 'message.part.delta') {
      const data = eventData(event);
      const partId =
        stringValue(data.partID) ??
        stringValue(data.partId) ??
        event.id ??
        `part-${fallbackIndex++}`;
      const part = ensurePart(turn, partId, data.field === 'text' ? 'text' : 'other');
      part.rawEvents.push(event);
      const delta = stringValue(data.delta);
      if (delta !== undefined) part.content = (part.content ?? '') + delta;
      continue;
    }

    const part = ensurePart(turn, event.id ?? `event-${fallbackIndex++}`, 'other');
    part.rawEvents.push(event);
  }

  return Array.from(turns.values()).sort((left, right) => {
    return (
      (left.startedAt ?? Number.MAX_SAFE_INTEGER) - (right.startedAt ?? Number.MAX_SAFE_INTEGER)
    );
  });
}
