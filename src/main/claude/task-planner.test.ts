import { expect, it } from 'vitest';
import type { ClaudeModel } from '../../shared/claude';
import type { ClaudeTask, TaskGroup } from '../../shared/claude-tasks';
import { planPrompt, readPlan, sortGroups, type PlanRequest } from './task-planner';

const task = (id: string, changes: Partial<ClaudeTask> = {}): ClaudeTask => ({
  id,
  text: `Make ${id}`,
  state: 'waiting',
  isBegun: false,
  result: '',
  ...changes,
});
const group = (id: string, changes: Partial<TaskGroup> = {}): TaskGroup => ({
  id,
  title: id,
  reason: '',
  tasks: [],
  after: [],
  agent: 'claude',
  model: null,
  effort: null,
  chat: null,
  ...changes,
});
const models: ClaudeModel[] = [
  { value: null, name: 'Default' },
  { value: 'sonnet', name: 'Sonnet', description: 'For most things', efforts: ['low', 'medium'] },
  { value: 'haiku', name: 'Haiku', efforts: [] },
];
const request = (changes: Partial<PlanRequest> = {}): PlanRequest => ({
  agent: 'claude',
  tasks: [task('door'), task('key'), task('menu')],
  begun: [],
  project: 'Scenes: Main',
  models,
  ...changes,
});
const plan = (...groups: unknown[]): string => JSON.stringify({ groups });
const shown = (groups: TaskGroup[]) =>
  groups.map(({ title, tasks, after }) => ({
    title,
    tasks,
    after: after.map((id) => groups.find((other) => other.id === id)?.title ?? id),
  }));

it('tells the planner about the tasks, the models and what was begun', () => {
  const lamp = task('lamp', { state: 'done', isBegun: true });
  const prompt = planPrompt(
    request({ begun: [{ group: group('x', { title: 'Lights' }), tasks: [lamp] }] }),
  );
  expect(prompt).toContain('- sonnet: Sonnet; For most things; efforts: low, medium');
  expect(prompt).toContain('G1: Lights\n- (done) Make lamp');
  expect(prompt).toContain('1. Make door\n2. Make key\n3. Make menu');
  expect(prompt).not.toContain('Default');
});

it('sorts groups by what they need', () => {
  const answer = plan(
    { id: 'A', title: 'Door', tasks: [1], after: ['B'], model: 'sonnet', effort: 'medium' },
    { id: 'B', title: 'Key', tasks: [2, 3], after: [], model: 'haiku', effort: 'low' },
  );
  const groups = readPlan(`Here it is:\n\`\`\`json\n${answer}\n\`\`\``, request());
  expect(shown(groups)).toEqual([
    { title: 'Key', tasks: ['key', 'menu'], after: [] },
    { title: 'Door', tasks: ['door'], after: ['Key'] },
  ]);
  // Haiku has no efforts here.
  expect(groups.map(({ model, effort }) => [model, effort])).toEqual([
    ['haiku', null],
    ['sonnet', 'medium'],
  ]);
});

it('places each task once, whatever the planner says', () => {
  const answer = plan(
    { id: 'A', title: 'Door', tasks: [1, 1, 9, 'x'], after: ['A', 'Z', 'B'], model: 'gpt' },
    { id: 'B', title: 'Again', tasks: [1, 2], after: ['A'] },
    { id: 'C', title: 'Nothing', tasks: [] },
    'nonsense',
  );
  const groups = readPlan(answer, request());
  expect(shown(groups)).toEqual([
    { title: 'Door', tasks: ['door'], after: [] },
    { title: 'Again', tasks: ['key'], after: ['Door'] },
    { title: 'Other tasks', tasks: ['menu'], after: [] },
  ]);
  expect(groups[0]!.model).toBeNull();
  expect(groups[2]!.model).toBe('sonnet');
  expect(() => readPlan('I cannot do that.', request())).toThrow('did not answer with a plan');
});

it('goes on in the chat of a group that was begun', () => {
  const begun = [{ group: group('lights', { chat: 'chat-1' }), tasks: [task('lamp')] }];
  const answer = plan({ id: 'A', title: 'More', tasks: [1, 2, 3], continues: 'G1' });
  const [more] = readPlan(answer, request({ begun }));
  expect(more).toMatchObject({ chat: 'chat-1', after: ['lights'] });
});

it('does not go on in a chat with another AI', () => {
  const begun = [{ group: group('lights', { chat: 'chat-1' }), tasks: [task('lamp')] }];
  const changes = { agent: 'chatgpt', begun, models: [{ value: 'gpt-big', name: 'Big' }] } as const;
  expect(planPrompt(request(changes))).toContain('G1: lights (of another agent)');
  const answer = plan({ id: 'A', title: 'More', tasks: [1, 2], continues: 'G1', model: 'gpt-big' });
  const groups = readPlan(answer, request(changes));
  expect(groups).toMatchObject([
    { agent: 'chatgpt', model: 'gpt-big', chat: null, after: ['lights'] },
    { agent: 'chatgpt', model: null, title: 'Other tasks' },
  ]);
  expect(() => readPlan('No.', request(changes))).toThrow('ChatGPT did not answer');
});

it('breaks circles of any length', () => {
  const sorted = sortGroups([
    group('a', { after: ['c'] }),
    group('b', { after: ['a'] }),
    group('c', { after: ['b'] }),
  ]);
  expect(sorted.map(({ id, after }) => [id, after])).toEqual([
    ['a', []],
    ['b', ['a']],
    ['c', ['b']],
  ]);
});
