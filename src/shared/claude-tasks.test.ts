import { expect, it } from 'vitest';
import { isTaskChange, splitTasks } from './claude-tasks';

it('makes one task of a text, and several of a list', () => {
  expect(splitTasks('  Make a door\nthat opens  ')).toEqual(['Make a door\nthat opens']);
  expect(splitTasks('- Make a door\n  that opens\n\n* [ ] A key\n3. A menu')).toEqual([
    'Make a door\n  that opens',
    'A key',
    'A menu',
  ]);
  expect(splitTasks('These:\n- a door\n- a key')).toEqual(['These:\n- a door\n- a key']);
  expect(splitTasks('- a door\r\n- a key')).toEqual(['a door', 'a key']);
  expect(splitTasks('-5 degrees at night')).toEqual(['-5 degrees at night']);
  expect(splitTasks(' \n ')).toEqual([]);
});

it('checks what the editor UI sends', () => {
  expect(isTaskChange({ kind: 'add', texts: ['Make a door'] })).toBe(true);
  expect(isTaskChange({ kind: 'add', texts: [' '] })).toBe(false);
  const configure = { kind: 'configure', group: 'a', agent: 'claude', model: null, effort: 'low' };
  expect(isTaskChange(configure)).toBe(true);
  expect(isTaskChange({ ...configure, model: '--x' })).toBe(false);
  expect(isTaskChange({ ...configure, agent: 'eliza' })).toBe(false);
  expect(isTaskChange({ kind: 'agent', agent: 'chatgpt' })).toBe(true);
  expect(isTaskChange({ kind: 'agent', agent: 'eliza' })).toBe(false);
  expect(isTaskChange({ kind: 'edits', edits: 'all' })).toBe(true);
  expect(isTaskChange({ kind: 'edits', edits: 'some' })).toBe(false);
  expect(isTaskChange({ kind: 'explode' })).toBe(false);
});
