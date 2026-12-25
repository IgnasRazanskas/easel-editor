import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isPackageTools, type PackageTool } from '../../../shared/package-tools';
import { PackageAi } from './ai';
import type { Added, Ai, AiTool } from './editor-api';
import { PackageScope } from './package-scope';

let shown: PackageTool[][];
let ai: PackageAi;
const report = vi.fn();
const nothing = (): Promise<void> => Promise.resolve();

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  shown = [];
  ai = new PackageAi((tools) => shown.push(tools));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function open(name = 'item-kit', check = (): void => undefined): { ai: Ai; scope: PackageScope } {
  const scope = new PackageScope(name, report);
  const add = (_kind: string, _id: string, cleanup: () => () => void): Added =>
    scope.add(cleanup());
  return { ai: ai.createAi('Item Kit', scope, add, check), scope };
}

const tool = (more: Partial<AiTool> = {}): AiTool => ({
  name: 'add_item',
  title: 'Add an item',
  description: 'Adds an item to the list.',
  run: () => 'Added.',
  ...more,
});

it('offers what packages add, and takes it away with them', async () => {
  const { ai: easel, scope } = open();
  const input = [
    { name: 'id', type: 'string', description: 'Its id.' },
    { name: 'kind', type: 'string', description: 'Kind.', options: ['tool', 'food'] },
    { name: 'sizes', type: 'number', description: 'Sizes.', array: true, min: 1, optional: true },
  ] as const;
  easel.addTool(tool({ input }));
  easel.addTool(tool({ name: 'list', readOnly: true }));
  await nothing();
  expect(shown).toHaveLength(1);
  expect(isPackageTools(shown[0])).toBe(true);
  expect(shown[0]).toMatchObject([
    {
      package: 'item-kit',
      name: 'item_kit_add_item',
      title: 'Item Kit: Add an item',
      changes: true,
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Its id.' },
          kind: { type: 'string', enum: ['tool', 'food'] },
          sizes: { type: 'array', items: { type: 'number', minimum: 1 } },
        },
        required: ['id', 'kind'],
        additionalProperties: false,
      },
    },
    { name: 'item_kit_list', changes: false },
  ]);
  expect(ai.find('item_kit_list')?.changes).toBe(false);
  scope.stop();
  await nothing();
  expect(shown.at(-1)).toEqual([]);
  expect(ai.find('item_kit_list')).toBeUndefined();
});

it('checks what a tool is called with, and gives its result as text', async () => {
  const run = vi.fn<AiTool['run']>((input) => ({ saved: input }));
  const input = [
    { name: 'count', type: 'number', description: 'How many.', min: 1, max: 9 },
    { name: 'note', type: 'string', description: 'A note.', optional: true },
  ] as const;
  open().ai.addTool(tool({ input, run }));
  await nothing();
  const { run: call } = ai.find('item_kit_add_item')!;
  expect(await call({ count: 3, note: null })).toBe('{"saved":{"count":3}}');
  await expect(call({})).rejects.toThrow('"count" has to be a number of at least 1 and at most 9.');
  await expect(call({ count: 10 })).rejects.toThrow('"count"');
  await expect(call({ count: 1, size: 2 })).rejects.toThrow('no "size". Possible: count, note');
  expect(run).toHaveBeenCalledTimes(1);
  run.mockReturnValue(undefined);
  expect(await call({ count: 1 })).toBe('Done.');
  run.mockReturnValue('x'.repeat(50_000));
  expect((await call({ count: 1 })).length).toBeLessThan(40_100);
  run.mockRejectedValue(new Error('No list yet. Call list first.'));
  await expect(call({ count: 1 })).rejects.toThrow('No list yet');
  expect(report).not.toHaveBeenCalled(); // it is for the AI, not for the user
});

it('does not wait forever, nor for a package that stopped', async () => {
  vi.useFakeTimers();
  const signals: AbortSignal[] = [];
  const { ai: easel, scope } = open();
  easel.addTool(
    tool({
      run: (_input, { signal }) => {
        signals.push(signal);
        return new Promise(() => undefined);
      },
    }),
  );
  await nothing();
  const { run } = ai.find('item_kit_add_item')!;
  const slow = expect(run({})).rejects.toThrow('longer than 5 minutes');
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  await slow;
  const left = expect(run({})).rejects.toThrow('changed or stopped');
  await nothing();
  scope.stop();
  await left;
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]);
});

it('refuses tools that would not work or are too much for a chat', async () => {
  const { ai: easel } = open();
  const refused = (more: Partial<AiTool>): (() => void) => {
    return () => void easel.addTool(tool(more));
  };
  expect(refused({ name: 'Add' })).toThrow('no name for a tool');
  expect(refused({ name: 'a'.repeat(60) })).toThrow('52 characters');
  expect(refused({ description: ' ' })).toThrow('needs a "description"');
  const input = { name: 'a', type: 'object' as 'string', description: 'A.' };
  expect(refused({ input: [input] })).toThrow('has to be string, number or boolean');
  expect(refused({ input: [{ ...input, type: 'string', description: '' }] })).toThrow('for the AI');
  expect(refused({ description: 'x'.repeat(4000) })).toThrow('4000 characters');
  const isEasels = open('get').ai;
  expect(() => isEasels.addTool(tool({ name: 'scene' }))).toThrow('Easel itself has a tool');
  const denied = open('other', () => {
    throw new Error('not allowed');
  }).ai;
  expect(() => denied.addTool(tool())).toThrow('not allowed');
  easel.addTool(tool());
  const same = open('item');
  expect(() => same.ai.addTool(tool({ name: 'kit_add_item' }))).toThrow('item-kit already has');

  for (const name of ['a', 'b', 'c', 'd']) {
    open(name).ai.addTool(tool({ description: 'x'.repeat(3500) }));
  }
  await nothing();
  expect(shown.at(-1)!.map(({ name }) => name)).toEqual([
    'item_kit_add_item',
    'a_add_item',
    'b_add_item',
    'c_add_item',
  ]);
  expect(report).toHaveBeenCalledTimes(1);
  expect(ai.find('d_add_item')).toBeUndefined();
});
