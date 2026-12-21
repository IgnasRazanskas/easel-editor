/** The scripts of a game in the order they load, which can be put into named groups. */
import type { GameSettings } from '../../../shared/game-settings';
import { h } from './dom';
import { SCRIPT_ORDER_DRAG_TYPE } from './drag-types';
import { renameInPlace } from './inline-rename';
import { addName, button } from './settings-dialog';

export interface ScriptGroup {
  name: string;
  scripts: string[];
}

/** A script by its path, or a group of them. */
export type ScriptEntry = string | ScriptGroup;

type ScriptSettings = Pick<GameSettings, 'scriptOrder' | 'scriptGroups'>;

/**
 * The list as the game loads it: first what is in the order, then the other scripts of the
 * project. A group is where its first script is, or in front of `before` while it is empty.
 */
export function scriptEntries(
  { scriptOrder, scriptGroups }: ScriptSettings,
  scripts: readonly string[],
): ScriptEntry[] {
  const paths = [...new Set([...scriptOrder, ...scripts])];
  const groups = scriptGroups.map(({ name, scripts: members, before }) => ({
    group: { name, scripts: paths.filter((path) => members.includes(path)) },
    before,
  }));
  const entries: ScriptEntry[] = [];
  const listed = new Set<ScriptGroup>();
  const list = (group: ScriptGroup): void => {
    if (!listed.has(group)) entries.push(group);
    listed.add(group);
  };
  for (const path of paths) {
    for (const { group, before } of groups) {
      if (!group.scripts.length && before === path) list(group);
    }
    const owner = groups.find(({ group }) => group.scripts.includes(path));
    if (owner) list(owner.group);
    else entries.push(path);
  }
  for (const { group } of groups) list(group);
  return entries;
}

/** What is written to the file for a list. */
export function scriptSettings(entries: readonly ScriptEntry[]): ScriptSettings {
  const scriptOrder = entries.flatMap((entry) =>
    typeof entry === 'string' ? entry : entry.scripts,
  );
  const scriptGroups: ScriptSettings['scriptGroups'] = [];
  let count = 0;
  for (const entry of entries) {
    if (typeof entry === 'string') {
      count++;
      continue;
    }
    const before = entry.scripts.length ? undefined : scriptOrder[count];
    count += entry.scripts.length;
    scriptGroups.push({
      name: entry.name,
      scripts: [...entry.scripts],
      ...(before ? { before } : {}),
    });
  }
  return { scriptOrder, scriptGroups };
}

const groupsOf = (entries: readonly ScriptEntry[]): ScriptGroup[] =>
  entries.filter((entry) => typeof entry !== 'string');

/**
 * Moves an entry in front of another one in a group, or in the list itself with `group` null.
 * With `before` null it goes to the end. Groups cannot be put into groups.
 */
export function moveScriptEntry(
  entries: ScriptEntry[],
  entry: ScriptEntry,
  group: ScriptGroup | null,
  before: ScriptEntry | null,
): void {
  if (entry === before || (group && typeof entry !== 'string')) return;
  const owner =
    typeof entry === 'string' ? groupsOf(entries).find((g) => g.scripts.includes(entry)) : null;
  const from: ScriptEntry[] = owner ? owner.scripts : entries;
  from.splice(from.indexOf(entry), 1);
  const to: ScriptEntry[] = group ? group.scripts : entries;
  to.splice(before === null ? to.length : to.indexOf(before), 0, entry);
}

/** Where a dragged entry would go, and the element that shows it. */
interface DropSpot {
  group: ScriptGroup | null;
  before: ScriptEntry | null;
  mark: Element;
  position: 'drop-before' | 'drop-after' | 'drop-into';
}

/** @param at How far down the element the mouse is, from 0 to 1. */
type DropTarget = (entry: ScriptEntry, at: number) => DropSpot | null;

export interface ScriptList {
  element: HTMLElement;
  /** Adds an entry from outside the project at the end, unless it is listed already. */
  add(path: string): void;
}

/**
 * Edits the order and the groups of scripts in `draft`.
 * @param scripts The scripts of the project, which cannot be removed.
 * @param open The names of the groups that are expanded. All others start collapsed.
 */
export function scriptList(
  draft: GameSettings,
  scripts: readonly string[],
  open: Set<string>,
): ScriptList {
  const entries = scriptEntries(draft, scripts);
  const list = h('div', { class: 'script-list' });
  const targets = new WeakMap<Element, DropTarget>();
  let dragged: ScriptEntry | null = null;
  let marked: DropSpot | null = null;

  const change = (): void => {
    Object.assign(draft, scriptSettings(entries));
    draw();
  };
  const move = (
    entry: ScriptEntry,
    group: ScriptGroup | null,
    before: ScriptEntry | null,
  ): void => {
    moveScriptEntry(entries, entry, group, before);
    change();
  };

  const draggable = (row: HTMLElement, entry: ScriptEntry): void => {
    row.draggable = true;
    row.prepend(h('span', { class: 'grip', text: '⠿', attrs: { 'aria-hidden': 'true' } }));
    row.addEventListener('dragstart', (e) => {
      dragged = entry;
      if (!e.dataTransfer) return;
      e.dataTransfer.setData(SCRIPT_ORDER_DRAG_TYPE, '');
      e.dataTransfer.effectAllowed = 'move';
    });
  };

  const moveButtons = (entry: ScriptEntry, group: ScriptGroup | null): HTMLButtonElement[] => {
    const siblings: ScriptEntry[] = group ? group.scripts : entries;
    const i = siblings.indexOf(entry);
    const up = button('↑', () => move(entry, group, siblings[i - 1] ?? null));
    const down = button('↓', () => move(entry, group, siblings[i + 2] ?? null));
    up.disabled = i === 0;
    down.disabled = i === siblings.length - 1;
    up.title = 'Move up';
    down.title = 'Move down';
    return [up, down];
  };

  const scriptRow = (path: string, group: ScriptGroup | null): HTMLElement => {
    const siblings: ScriptEntry[] = group ? group.scripts : entries;
    const remove = button('Remove', () => {
      const from: ScriptEntry[] = group ? group.scripts : entries;
      from.splice(from.indexOf(path), 1);
      change();
    });
    const row = h(
      'div',
      { class: 'game-row script-row' },
      h('span', { class: 'script-path', text: path }),
      ...moveButtons(path, group),
      !scripts.includes(path) && remove,
    );
    draggable(row, path);
    targets.set(row, (entry, at) => {
      // A group goes around the group that this script is in.
      if (group && typeof entry !== 'string') return null;
      const next = siblings[siblings.indexOf(path) + 1] ?? null;
      return at < 0.5
        ? { group, before: path, mark: row, position: 'drop-before' }
        : { group, before: next, mark: row, position: 'drop-after' };
    });
    return row;
  };

  const groupBox = (group: ScriptGroup): HTMLElement => {
    const body = h(
      'div',
      { class: 'script-group-body' },
      ...group.scripts.map((path) => scriptRow(path, group)),
      !group.scripts.length && h('p', { text: 'Drag scripts here.' }),
    );
    const arrow = h('span', { class: 'group-arrow', attrs: { 'aria-hidden': 'true' } });
    const name = h('span', { class: 'group-name', text: group.name });
    const toggle = h('button', { class: 'group-toggle', attrs: { type: 'button' } }, arrow, name);
    const showOpen = (): void => {
      const isOpen = open.has(group.name);
      body.hidden = !isOpen;
      arrow.textContent = isOpen ? '▾' : '▸';
      toggle.setAttribute('aria-expanded', String(isOpen));
    };
    toggle.addEventListener('click', () => {
      if (!open.delete(group.name)) open.add(group.name);
      showOpen();
    });
    showOpen();
    const count = group.scripts.length;
    const header = h(
      'div',
      { class: 'game-row script-group-header' },
      toggle,
      h('span', { class: 'count', text: count === 1 ? '1 script' : `${count} scripts` }),
      ...moveButtons(group, null),
      button('Rename', () => rename()),
      button('Ungroup', () => {
        entries.splice(entries.indexOf(group), 1, ...group.scripts);
        open.delete(group.name);
        change();
      }),
    );
    draggable(header, group);
    const rename = (): void => {
      header.draggable = false; // or the mouse could not select text in the field
      renameInPlace(toggle, group.name, (typed) => {
        const next = typed?.trim();
        if (next && !groupsOf(entries).some((g) => g.name === next)) {
          if (open.delete(group.name)) open.add(next);
          group.name = next;
          name.textContent = next;
          Object.assign(draft, scriptSettings(entries));
        }
        // Only the field is replaced, so that a button that was clicked is still there.
        header.querySelector('.inline-rename')?.replaceWith(toggle);
        header.draggable = true;
        showOpen();
        list.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };
    const box = h('div', { class: 'script-group' }, header, body);

    /** Around the whole group, in the list itself. */
    const beside = (at: number, mark: Element): DropSpot =>
      at < 0.5
        ? { group: null, before: group, mark, position: 'drop-before' }
        : {
            group: null,
            before: entries[entries.indexOf(group) + 1] ?? null,
            mark,
            position: 'drop-after',
          };
    const into = (mark: Element): DropSpot => ({
      group,
      before: null,
      mark,
      position: 'drop-into',
    });
    targets.set(header, (entry, at) => {
      if (typeof entry !== 'string') return beside(at, box);
      if (at < 0.3) return beside(0, header);
      if (at <= 0.7) return into(header);
      // Below the header of an open group is its first script.
      const first = group.scripts[0];
      if (!open.has(group.name) || first === undefined) return beside(1, header);
      return { group, before: first, mark: header, position: 'drop-after' };
    });
    targets.set(box, (entry, at) => (typeof entry === 'string' ? into(header) : beside(at, box)));
    return box;
  };

  function draw(): void {
    list.replaceChildren(
      ...entries.map((entry) =>
        typeof entry === 'string' ? scriptRow(entry, null) : groupBox(entry),
      ),
    );
  }

  /** Where the mouse of a drag event would drop, from the innermost element that takes it. */
  const spotAt = (e: DragEvent): DropSpot | null => {
    if (dragged === null) return null;
    for (let node = e.target; node instanceof Element; node = node.parentElement) {
      if (node === list) return { group: null, before: null, mark: list, position: 'drop-into' };
      const { top, height } = node.getBoundingClientRect();
      const spot = targets.get(node)?.(dragged, (e.clientY - top) / (height || 1));
      if (spot) return spot;
    }
    return null;
  };
  const mark = (spot: DropSpot | null): void => {
    marked?.mark.classList.remove(marked.position);
    marked = spot;
    marked?.mark.classList.add(marked.position);
  };
  const end = (): void => {
    mark(null);
    dragged = null;
  };
  list.addEventListener('dragover', (e) => {
    const spot = spotAt(e);
    mark(spot);
    if (!spot) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  });
  list.addEventListener('dragleave', (e) => {
    if (!(e.relatedTarget instanceof Node && list.contains(e.relatedTarget))) mark(null);
  });
  list.addEventListener('drop', (e) => {
    const spot = spotAt(e);
    const entry = dragged;
    end();
    if (!spot || entry === null) return;
    e.preventDefault();
    move(entry, spot.group, spot.before);
  });
  list.addEventListener('dragend', end);
  // Enter and Escape belong to the field for the name, not to the dialog around it.
  list.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        if (e.target instanceof HTMLInputElement) e.preventDefault();
      }
    },
    true,
  );
  draw();

  const newGroup = addName(
    'Group name',
    (name) => groupsOf(entries).some((group) => group.name === name),
    (name) => {
      // At the top, next to where it was named, and open for what gets dragged into it.
      entries.unshift({ name, scripts: [] });
      open.add(name);
      change();
    },
    'Add Group',
  );

  return {
    element: h('div', {}, newGroup, list),
    add(path) {
      if (scriptSettings(entries).scriptOrder.includes(path)) return;
      entries.push(path);
      change();
    },
  };
}
