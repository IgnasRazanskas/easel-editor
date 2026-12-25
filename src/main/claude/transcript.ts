import { randomUUID } from 'node:crypto';
import type { ChatItem, TokenUsage, ToolItem } from '../../shared/claude';
import { asRecord, isRecord } from '../../shared/records';
import type { Message } from './claude-process';

/** Longer results of tools are cut off: they are for Claude, and make the file of the chat large. */
const MAX_OUTPUT = 8000;

interface TextItem {
  id: string;
  kind: 'assistant' | 'thinking';
  text: string;
}

/** What was said in a chat, made from the messages of the program as they arrive. */
export class Transcript {
  /** Texts that are being written, by their place in the message. */
  private readonly open = new Map<unknown, { kind: TextItem['kind']; item: TextItem | null }>();
  /** Texts that arrived in parts, and will be repeated as a whole. */
  private unconfirmed: TextItem[] = [];

  /**
   * @param onChange Called with an item that is new or was changed.
   * @param titleOf Says what to call a tool that the editor UI does not know itself.
   */
  constructor(
    readonly items: ChatItem[],
    private readonly onChange: (item: ChatItem) => void,
    private readonly titleOf: (name: string) => string | undefined = () => undefined,
  ) {}

  addUser(text: string): void {
    this.add({ id: randomUUID(), kind: 'user', text });
  }

  addNotice(tone: 'info' | 'error', text: string): void {
    this.add({ id: randomUUID(), kind: 'notice', tone, text });
  }

  addReply(text: string): void {
    this.add({ id: randomUUID(), kind: 'assistant', text });
  }

  addUsage(usage: TokenUsage): void {
    this.add({ id: randomUUID(), kind: 'usage', ...usage });
  }

  /** Marks the tools that will not finish anymore. */
  stopTools(): void {
    this.open.clear();
    this.unconfirmed = [];
    for (const item of this.items) {
      if (item.kind !== 'tool' || item.state !== 'running') continue;
      item.state = 'stopped';
      this.onChange(item);
    }
  }

  /**
   * Takes over what is in a message, if it is a part of the conversation.
   * @returns The tools that finished with it.
   */
  receive(message: Message): ToolItem[] {
    // What a subagent does is a part of the tool that started it, which is shown already.
    if (typeof message.parent_tool_use_id === 'string') return [];
    if (message.type === 'stream_event') this.stream(asRecord(message.event));
    else if (message.type === 'assistant') {
      for (const block of blocksOf(message)) this.confirm(block);
    } else if (message.type === 'user') {
      return blocksOf(message).flatMap((block) => this.finishTool(block) ?? []);
    }
    return [];
  }

  /** A part of a message, while it is being written. */
  private stream(event: Message): void {
    switch (event.type) {
      case 'message_start':
        this.open.clear();
        this.unconfirmed = [];
        break;
      case 'content_block_start': {
        const block = asRecord(event.content_block);
        if (block.type === 'tool_use') this.confirm(block);
        else if (block.type === 'text')
          this.open.set(event.index, { kind: 'assistant', item: null });
        else if (block.type === 'thinking') {
          this.open.set(event.index, { kind: 'thinking', item: null });
        }
        break;
      }
      case 'content_block_delta': {
        const delta = asRecord(event.delta);
        const text = delta.type === 'text_delta' ? delta.text : delta.thinking;
        const block = this.open.get(event.index);
        if (!block || typeof text !== 'string' || text === '') break;
        if (block.item) {
          block.item.text += text;
          this.onChange(block.item);
        } else {
          block.item = { id: randomUUID(), kind: block.kind, text };
          this.unconfirmed.push(block.item);
          this.add(block.item);
        }
        break;
      }
      case 'content_block_stop':
        this.open.delete(event.index);
        break;
    }
  }

  /** A finished part of a message, which was shown before if it arrived in parts. */
  private confirm(block: Message): void {
    if (block.type === 'tool_use') {
      const id = String(block.id);
      const input = asRecord(block.input);
      const known = this.findTool(id);
      if (known) {
        known.input = input;
        this.onChange(known);
        return;
      }
      const name = String(block.name);
      const title = this.titleOf(name);
      const about = { name, ...(title === undefined ? {} : { title }) };
      this.add({ id, kind: 'tool', ...about, input, state: 'running', output: '' });
      return;
    }
    const [kind, text] =
      block.type === 'text'
        ? (['assistant', block.text] as const)
        : block.type === 'thinking'
          ? (['thinking', block.thinking] as const)
          : [];
    if (!kind || typeof text !== 'string' || text === '') return;
    const index = this.unconfirmed.findIndex((item) => item.kind === kind);
    const [shown] = index < 0 ? [] : this.unconfirmed.splice(index, 1);
    if (!shown) this.add({ id: randomUUID(), kind, text });
    else if (shown.text !== text) {
      shown.text = text;
      this.onChange(shown);
    }
  }

  private finishTool(block: Message): ToolItem | null {
    if (block.type !== 'tool_result') return null;
    const tool = this.findTool(String(block.tool_use_id));
    if (!tool) return null;
    tool.state = block.is_error === true ? 'failed' : 'done';
    tool.output = shorten(textOf(block.content));
    this.onChange(tool);
    return tool;
  }

  private findTool(id: string): ToolItem | undefined {
    return this.items.findLast((item): item is ToolItem => item.kind === 'tool' && item.id === id);
  }

  private add(item: ChatItem): void {
    this.items.push(item);
    this.onChange(item);
  }
}

function blocksOf(message: Message): Message[] {
  const { content } = asRecord(message.message);
  return Array.isArray(content) ? content.filter(isRecord) : [];
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter(isRecord)
    .map((part) => (typeof part.text === 'string' ? part.text : `[${String(part.type)}]`))
    .join('\n');
}

function shorten(text: string): string {
  return text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}…` : text;
}
