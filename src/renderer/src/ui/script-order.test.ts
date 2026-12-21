// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { gameSettings } from '../../../shared/game-settings';
import { moveScriptEntry, scriptEntries, scriptList, scriptSettings } from './script-order';

const scripts = ['a.js', 'b.js', 'c.js'];

describe('script groups', () => {
  it('lists a group where its first script loads, and empty groups where they were', () => {
    const entries = scriptEntries(
      {
        scriptOrder: ['c.js', 'a.js'],
        scriptGroups: [
          { name: 'Empty', scripts: [], before: 'c.js' },
          { name: 'Game', scripts: ['a.js', 'c.js'] },
          { name: 'Last', scripts: [] },
        ],
      },
      scripts,
    );
    expect(entries).toEqual([
      { name: 'Empty', scripts: [] },
      { name: 'Game', scripts: ['c.js', 'a.js'] },
      'b.js',
      { name: 'Last', scripts: [] },
    ]);
  });

  it('writes the flat load order and keeps the place of an empty group', () => {
    const entries = ['a.js', { name: 'Empty', scripts: [] }, { name: 'Game', scripts: ['b.js'] }];
    const written = scriptSettings(entries);
    expect(written).toEqual({
      scriptOrder: ['a.js', 'b.js'],
      scriptGroups: [
        { name: 'Empty', scripts: [], before: 'b.js' },
        { name: 'Game', scripts: ['b.js'] },
      ],
    });
    expect(scriptEntries(written, [])).toEqual(entries);
  });

  it('moves scripts into and out of groups, but no group into a group', () => {
    const group = { name: 'Game', scripts: ['b.js'] };
    const other = { name: 'Other', scripts: [] };
    const entries = ['a.js', group, other, 'c.js'];
    moveScriptEntry(entries, 'a.js', group, null);
    expect(group.scripts).toEqual(['b.js', 'a.js']);
    moveScriptEntry(entries, 'a.js', null, null);
    expect(entries).toEqual([group, other, 'c.js', 'a.js']);
    moveScriptEntry(entries, other, group, null);
    moveScriptEntry(entries, other, null, group);
    expect(entries).toEqual([other, group, 'c.js', 'a.js']);
  });
});

describe('the script list', () => {
  function setup(open = new Set<string>()) {
    const draft = gameSettings({
      scriptOrder: ['b.js'],
      scriptGroups: [{ name: 'Game', scripts: ['b.js'] }],
    });
    const list = scriptList(draft, structuredClone(draft), scripts, open);
    document.body.replaceChildren(list.element);
    return { draft, list };
  }
  const find = (selector: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`No ${selector}`);
    return found;
  };
  const row = (path: string): HTMLElement => {
    const found = [...document.querySelectorAll<HTMLElement>('.script-row')].find(
      (r) => r.querySelector('.script-path')?.textContent === path,
    );
    if (!found) throw new Error(`No row for ${path}`);
    return found;
  };
  /** Drags one element onto another, `at` this far down it. */
  function drag(from: HTMLElement, to: HTMLElement, at: number): void {
    to.getBoundingClientRect = () => ({ top: 0, height: 100 }) as DOMRect;
    const send = (type: string, target: HTMLElement): void => {
      target.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientY: at * 100 }),
      );
    };
    send('dragstart', from);
    send('dragover', to);
    send('drop', to);
  }

  it('starts with groups collapsed and expands them on click', () => {
    setup();
    const body = find('.script-group-body');
    expect(body.hidden).toBe(true);
    find('.group-toggle').click();
    expect(body.hidden).toBe(false);
    expect(find('.group-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('drops a script above or below another one, and into a group', () => {
    const { draft } = setup();
    drag(row('c.js'), row('a.js'), 0.2);
    expect(draft.scriptOrder).toEqual(['b.js', 'c.js', 'a.js']);
    drag(row('c.js'), row('a.js'), 0.8);
    expect(draft.scriptOrder).toEqual(['b.js', 'a.js', 'c.js']);
    drag(row('c.js'), find('.script-group-header'), 0.5);
    expect(draft.scriptGroups).toEqual([{ name: 'Game', scripts: ['b.js', 'c.js'] }]);
    expect(draft.scriptOrder).toEqual(['b.js', 'c.js', 'a.js']);
  });

  it('drags a whole group below a script', () => {
    const { draft } = setup();
    drag(find('.script-group-header'), row('a.js'), 0.8);
    expect(draft.scriptOrder).toEqual(['a.js', 'b.js', 'c.js']);
  });

  const marked = (): (string | null)[] =>
    [...document.querySelectorAll('.changed')].map((element) => element.textContent);

  it('counts and marks what was dragged, not what it passed', () => {
    const { list } = setup();
    expect(list.changes()).toBe(0);
    drag(row('c.js'), row('a.js'), 0.2);
    expect(list.changes()).toBe(1);
    expect(marked()).toEqual(['c.js']);
    drag(row('c.js'), row('a.js'), 0.8);
    expect(list.changes()).toBe(0);
    expect(marked()).toEqual([]);
  });

  it('counts a new group, what moves into it, renames and removals', () => {
    const { list } = setup(new Set(['Game']));
    const button = (text: string): HTMLButtonElement =>
      [...find('.script-group-header').querySelectorAll('button')].find(
        (b) => b.textContent === text,
      )!;
    drag(row('a.js'), find('.script-group-header'), 0.5);
    expect(list.changes()).toBe(1);
    // The group shows that something in it changed, which matters while it is collapsed.
    expect(marked()).toEqual(['Game', 'a.js']);

    button('Rename').click();
    const rename = find('.inline-rename') as HTMLInputElement;
    rename.value = 'Play';
    rename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(list.changes()).toBe(2);

    button('Ungroup').click();
    // The group is gone and a.js was not in it before; b.js only lost its group.
    expect(list.changes()).toBe(1);
    expect(find('.removed-changes').textContent).toBe('Removed: group Game');
  });

  it('adds, renames and removes groups without removing scripts', () => {
    const open = new Set<string>();
    const { draft } = setup(open);
    const name = find('input[aria-label="Group name"]') as HTMLInputElement;
    name.value = ' Tools ';
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(draft.scriptGroups[0]).toEqual({ name: 'Tools', scripts: [], before: 'b.js' });
    expect(open.has('Tools')).toBe(true);

    [...find('.script-group-header').querySelectorAll('button')]
      .find((b) => b.textContent === 'Rename')!
      .click();
    const rename = find('.inline-rename') as HTMLInputElement;
    rename.value = 'Helpers';
    rename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(draft.scriptGroups.map((group) => group.name)).toEqual(['Helpers', 'Game']);
    expect(find('.group-name').textContent).toBe('Helpers');

    for (let i = 0; i < 2; i++) {
      [...find('.script-group-header').querySelectorAll('button')]
        .find((b) => b.textContent === 'Ungroup')!
        .click();
    }
    expect(draft.scriptGroups).toEqual([]);
    expect(draft.scriptOrder).toEqual(['b.js', 'a.js', 'c.js']);
  });
});
