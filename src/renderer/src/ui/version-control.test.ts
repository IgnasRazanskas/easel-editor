// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentId } from '../../../shared/claude';
import type { VersionControlBridge } from '../../../shared/ipc';
import type {
  ChangedFile,
  Commit,
  DiffLine,
  FileComparison,
  RepositoryState,
  VersionControlAction,
  VersionControlState,
} from '../../../shared/version-control';
import { VersionControlPanel } from './version-control';

const LEVEL = 'public/levels/Level.scene.json';
const NOTES = 'notes.txt';

/** A scene with a door and a lamp. */
function scene(doorX: number, { lamp = true, speed = 1 } = {}): string {
  const object = (id: string, name: string, ...components: object[]): object => ({
    id,
    name,
    parent: null,
    components,
  });
  return JSON.stringify({
    format: 'easel-scene',
    version: 1,
    name: 'Level',
    objects: [
      object(
        'door',
        'Door',
        { type: 'transform', position: [doorX, 0, 0] },
        { type: 'script:slide', attributes: { slideSpeed: speed, target: lamp ? 'lamp' : null } },
      ),
      ...(lamp ? [object('lamp', 'Lamp')] : []),
    ],
  });
}

const repository = (changes: Partial<RepositoryState> = {}): RepositoryState => ({
  kind: 'repository',
  branch: 'main',
  commit: 'a'.repeat(40),
  upstream: null,
  branches: [
    { name: 'main', localName: null },
    { name: 'swamp', localName: null },
    { name: 'origin/main', localName: 'main' },
    { name: 'origin/caves', localName: 'caves' },
  ],
  files: [
    { path: LEVEL, status: 'changed' },
    { path: NOTES, status: 'added', isNew: true },
  ],
  merge: null,
  blocked: null,
  author: { name: 'Ada', email: 'ada@example.com' },
  ...changes,
});

let state: VersionControlState;
let isDirty: boolean;
let isShown: boolean;
let panel: VersionControlPanel;
let ran: VersionControlAction[];
const bridge = {
  commitAgents: vi.fn((): Promise<AgentId[]> => Promise.resolve(['claude', 'chatgpt'])),
  commitMessage: vi.fn<VersionControlBridge['commitMessage']>(),
  read: vi.fn(() => Promise.resolve(structuredClone(state))),
  history: vi.fn((): Promise<Commit[]> => Promise.resolve([])),
  commitFiles: vi.fn((): Promise<ChangedFile[]> => Promise.resolve([])),
  compare: vi.fn((): Promise<FileComparison> => Promise.resolve({ kind: 'binary' })),
  conflict: vi.fn<VersionControlBridge['conflict']>(),
  run: vi.fn((action: VersionControlAction) => {
    ran.push(action);
    return Promise.resolve('Done.');
  }),
};
const context = {
  agent: (): AgentId => 'chatgpt',
  isShown: () => isShown,
  isDirty: () => isDirty,
  save: vi.fn(() => {
    isDirty = false;
    return Promise.resolve(true);
  }),
  settled: () => Promise.resolve(),
  replaceFiles: vi.fn((action: () => Promise<string>) => action()),
  openInCodeEditor: vi.fn(() => Promise.resolve()),
};

beforeEach(() => {
  state = repository();
  isDirty = false;
  isShown = true;
  ran = [];
  panel = new VersionControlPanel(bridge, context);
  document.body.replaceChildren(panel.element);
});
afterEach(() => vi.clearAllMocks());

const find = <T extends HTMLElement>(selector: string) => panel.element.querySelector<T>(selector)!;
const all = (selector: string) => [...panel.element.querySelectorAll<HTMLElement>(selector)];
const texts = (selector: string) => all(selector).map((element) => element.textContent);
const settle = () => new Promise((resolve) => setTimeout(resolve));
async function click(text: string, among = 'button'): Promise<void> {
  const element = all(among).find((e) => e.textContent?.includes(text) && !e.closest('[hidden]'));
  if (!element) throw new Error(`There is no ${text}`);
  element.click();
  await settle();
}
const commitButton = () => find<HTMLButtonElement>('.versions-commit .primary');
const generate = () => find<HTMLButtonElement>('.versions-generate button');
const message = () => find<HTMLTextAreaElement>('textarea');

it('drafts a message for checked files with the chosen AI and leaves committing to the user', async () => {
  await panel.refresh();
  const agent = find<HTMLSelectElement>('.versions-generate select');
  expect(agent.value).toBe('chatgpt');
  expect(bridge.commitMessage).not.toHaveBeenCalled();
  find(`[aria-label="Commit ${NOTES}"]`).click();
  agent.value = 'claude';
  agent.dispatchEvent(new Event('change'));
  bridge.commitMessage.mockResolvedValueOnce('Move the door');
  await click('Generate');
  expect(bridge.commitMessage).toHaveBeenCalledExactlyOnceWith('claude', [LEVEL]);
  expect(message().value).toBe('Move the door');
  expect(generate().disabled).toBe(true);
  expect(ran).toEqual([]);
  expect(context.save).not.toHaveBeenCalled();
  message().value += ' upstairs';
  await click('Commit 1 File');
  expect(ran).toEqual([{ action: 'commit', paths: [LEVEL], message: 'Move the door upstairs' }]);
  expect(generate().disabled).toBe(false);
  find(`[aria-label="Commit ${LEVEL}"]`).click();
  expect(find('.versions-generate').hidden).toBe(true);
});

it('protects edits and ignores a draft for an old selection without blocking the panel', async () => {
  await panel.refresh();
  let reply!: (text: string) => void;
  const pending = () =>
    new Promise<string>((resolve) => {
      reply = resolve;
    });
  bridge.commitMessage.mockReturnValueOnce(pending());
  await click('Generate');
  expect(generate().disabled).toBe(true);
  expect(generate().textContent).toBe('Generating…');
  expect(panel.element.inert).toBeFalsy();
  find(`[aria-label="Commit ${NOTES}"]`).click();
  reply('Old selection');
  await settle();
  expect(message().value).toBe('');
  bridge.commitMessage.mockReturnValueOnce(pending());
  await click('Generate');
  message().value = 'My message';
  message().dispatchEvent(new Event('input'));
  reply('Too late');
  await settle();
  expect(message().value).toBe('My message');
});

it('keeps manual commits available without an installed AI', async () => {
  bridge.commitAgents.mockResolvedValueOnce([]);
  await panel.refresh();
  expect(generate().disabled).toBe(true);
  expect(generate().title).toContain('Install');
  expect(commitButton().disabled).toBe(false);
  expect(bridge.commitMessage).not.toHaveBeenCalled();
});

it('uses the installed AI, reports generation errors and keeps merge messages intact', async () => {
  bridge.commitAgents.mockResolvedValueOnce(['claude']);
  bridge.commitMessage.mockRejectedValueOnce(new Error('Sign in first.'));
  await panel.refresh();
  await click('Generate');
  expect(bridge.commitMessage).toHaveBeenCalledExactlyOnceWith('claude', [LEVEL, NOTES]);
  expect(find('[role=alert]').textContent).toBe('Sign in first.');
  expect(generate().disabled).toBe(false);
  state = repository({ merge: { branch: 'swamp', message: 'Merge swamp' } });
  await panel.refresh();
  expect(find('.versions-generate').hidden).toBe(true);
  expect(message().value).toBe('Merge swamp');
});

it('confirms uncommit from History, restores the message and lets the user recommit a subset', async () => {
  state = repository({ files: [] });
  await panel.refresh();
  await click('History');
  await click('Uncommit Last…');
  expect(find('.versions-form').textContent).toContain('aaaaaaa on main');
  expect(document.activeElement?.textContent).toBe('Cancel');
  await click('Cancel');
  expect(ran).toEqual([]);
  await click('Uncommit Last…');
  bridge.run.mockImplementationOnce((action) => {
    ran.push(action);
    state = repository({ commit: 'b'.repeat(40) });
    return Promise.resolve('Door and notes\n\nMove the door upstairs.');
  });
  await click('Uncommit', '.versions-form button');
  expect(ran).toEqual([{ action: 'uncommit', branch: 'main', commit: 'a'.repeat(40) }]);
  expect(context.replaceFiles).not.toHaveBeenCalled();
  expect(find('.versions-commit').hidden).toBe(false);
  expect(message().value).toBe('Door and notes\n\nMove the door upstairs.');
  expect(document.activeElement).toBe(message());
  find(`[aria-label="Commit ${NOTES}"]`).click();
  message().value = 'Move the door';
  await click('Commit 1 File');
  expect(ran.at(-1)).toEqual({ action: 'commit', paths: [LEVEL], message: 'Move the door' });
});

it('blocks uncommit for unchecked or unsaved changes, including while confirming', async () => {
  const uncommit = () =>
    all('.versions-header button').find(
      (button) => button.textContent === 'Uncommit Last…',
    ) as HTMLButtonElement;
  await panel.refresh();
  find('.versions-choose input').click();
  expect(uncommit().disabled).toBe(true);
  state = repository({ files: [] });
  await panel.refresh();
  expect(uncommit().disabled).toBe(false);
  await click('Uncommit Last…');
  isDirty = true;
  panel.updateDirty();
  expect(uncommit().disabled).toBe(true);
  await click('Uncommit', '.versions-form button');
  expect(ran).toEqual([]);
  expect(find('[role=alert]').textContent).toContain('unsaved changes');
  await click('Cancel');
  isDirty = false;
  state = repository({ files: [], upstream: { name: 'origin/main', ahead: 0, behind: 0 } });
  await panel.refresh();
  expect(uncommit().disabled).toBe(true);
});

it('commits the files that are chosen', async () => {
  await panel.refresh();
  expect(texts('.version-file .version-name')).toEqual(['Level.scene.json', NOTES]);
  expect(texts('.version-file .version-kind')).toEqual(['changed', 'new']);
  expect(commitButton().textContent).toBe('Commit 2 Files');
  find(`[aria-label="Commit ${NOTES}"]`).click();
  expect(commitButton().textContent).toBe('Commit 1 File');

  commitButton().click();
  await settle();
  expect(find('[role=alert]').textContent).toBe('Describe the changes in a message first.');
  message().value = 'Move the door';
  commitButton().click();
  await settle();
  expect(ran).toEqual([{ action: 'commit', message: 'Move the door', paths: [LEVEL] }]);
  expect(message().value).toBe('');
  expect(find('[role=status]').textContent).toBe('Done.');
  expect(find('[role=alert]').textContent).toBe('');
});

it('saves the open scene first, and commits it even if it had no changes yet', async () => {
  state = repository({ files: [] });
  await panel.refresh();
  expect(commitButton().disabled).toBe(true);
  isDirty = true;
  panel.updateDirty();
  expect(commitButton().textContent).toBe('Save and Commit');
  context.save.mockImplementationOnce(() => {
    isDirty = false;
    state = repository({ files: [{ path: LEVEL, status: 'changed' }] });
    return Promise.resolve(true);
  });
  message().value = 'Move the door';
  await click('Save and Commit');
  expect(ran).toEqual([{ action: 'commit', message: 'Move the door', paths: [LEVEL] }]);

  isDirty = true;
  panel.updateDirty();
  context.save.mockResolvedValueOnce(false);
  message().value = 'Again';
  await click('Save and Commit');
  expect(ran).toHaveLength(1);
  expect(message().value).toBe('Again');
  expect(find('[role=alert]').textContent).toContain('Nothing was committed');
});

it('discards changes only after asking', async () => {
  await panel.refresh();
  find(`[aria-label="Discard changes to ${NOTES}…"]`).click();
  expect(find('.versions-form').textContent).toContain('the file is deleted');
  expect(document.activeElement?.textContent).toBe('Cancel');
  await click('Cancel', '.versions-form button');
  expect(ran).toEqual([]);

  find(`[aria-label="Commit ${NOTES}"]`).click();
  await click('Discard Checked…');
  expect(find('.versions-form p').textContent).toBe(
    `Discard the changes to ${LEVEL}? This cannot be undone.`,
  );
  await click('Discard', '.versions-form button');
  expect(ran).toEqual([{ action: 'discard', paths: [LEVEL] }]);
  expect(context.replaceFiles).toHaveBeenCalledTimes(1);
  expect(find('.versions-form').hidden).toBe(true);
});

it('pushes and pulls, and tells why that failed', async () => {
  state = repository({ upstream: { name: 'origin/main', ahead: 2, behind: 1 } });
  await panel.refresh();
  await click('Push (2)');
  expect(context.replaceFiles).not.toHaveBeenCalled();
  await click('Pull (1)');
  expect(context.replaceFiles).toHaveBeenCalledTimes(1);
  expect(ran).toEqual([{ action: 'push' }, { action: 'pull' }]);

  bridge.run.mockRejectedValueOnce(new Error('Push failed. Pull first.'));
  await click('Push (2)');
  expect(find('[role=alert]').textContent).toBe('Push failed. Pull first.');
  expect(find('[role=status]').textContent).toBe('');
});

it('asks who the user is only if Git does not know', async () => {
  await panel.refresh();
  expect(find('.versions-author').hidden).toBe(true);
  state = repository({ author: null });
  await panel.refresh();
  expect(find('.versions-author').hidden).toBe(false);
  const [name, email] = all('.versions-author input') as HTMLInputElement[];
  name!.value = 'Ada';
  email!.value = 'ada@example.com';
  message().value = 'First';
  commitButton().click();
  await settle();
  expect(ran).toMatchObject([{ author: { name: 'Ada', email: 'ada@example.com' } }]);
});

it('starts version control, and tells why it cannot be used', async () => {
  state = { kind: 'none' };
  await panel.refresh();
  expect(find('.versions-body').hidden).toBe(true);
  await click('Start Version Control');
  expect(ran).toEqual([{ action: 'init' }]);

  state = { kind: 'unavailable', message: 'Git was not found.' };
  await panel.refresh();
  expect(find('.versions-notice').textContent).toBe('Git was not found.');
});

it('switches branches, and shows the open one again if that fails', async () => {
  await panel.refresh();
  const select = () => find<HTMLSelectElement>('.versions-header select');
  expect([...select().options].map(({ value }) => value)).toEqual([
    'main',
    'swamp',
    'origin/caves',
  ]);
  context.replaceFiles.mockRejectedValueOnce(new Error('Save it first.'));
  select().value = 'swamp';
  select().dispatchEvent(new Event('change'));
  await settle();
  expect(select().value).toBe('main');
  expect(find('[role=alert]').textContent).toBe('Save it first.');

  select().value = 'origin/caves';
  select().dispatchEvent(new Event('change'));
  await settle();
  expect(ran).toEqual([{ action: 'switch', branch: 'origin/caves' }]);
});

it('makes branches and merges them', async () => {
  await panel.refresh();
  await click('New Branch…');
  find<HTMLInputElement>('.versions-form input').value = 'boss';
  await click('Create and Switch');
  expect(find('.versions-form').hidden).toBe(true);

  await click('Merge…');
  const options = [...find<HTMLSelectElement>('.versions-form select').options];
  expect(options.map(({ value }) => value)).toEqual(['swamp', 'origin/main', 'origin/caves']);
  await click('Merge', '.versions-form button');
  expect(ran).toEqual([
    { action: 'create-branch', name: 'boss' },
    { action: 'merge', branch: 'swamp' },
  ]);
  expect(context.replaceFiles).toHaveBeenCalledTimes(1);
});

it('shows what changed in a scene by object', async () => {
  const comparison: FileComparison = {
    kind: 'scene',
    before: scene(1),
    after: scene(2.5, { lamp: false }),
    lines: [{ kind: 'added', text: '"x"' }],
  };
  bridge.compare.mockResolvedValue(comparison);
  await panel.refresh();
  await click('Level.scene.json', '.version-file');
  expect(bridge.compare).toHaveBeenLastCalledWith(LEVEL, null);
  expect(texts('.version-path')).toEqual(['Door', 'Lamp']);
  expect(texts('.version-objects .version-kind')).toEqual(['Changed', 'Removed']);
  expect(
    all('.version-objects tr').map((row) => [...row.children].map((c) => c.textContent)),
  ).toEqual([
    ['Transform › Position', '1, 0, 0', '→', '2.5, 0, 0'],
    ['Slide › Target', 'Lamp', '→', 'None'],
  ]);

  // Nothing is made anew if nothing changed.
  const row = find('.version-objects li');
  await panel.refresh();
  expect(find('.version-objects li')).toBe(row);
});

it('leaves out defaults that were only written to the file', async () => {
  const written = JSON.parse(scene(1)) as { objects: { components: object[] }[] };
  Object.assign(written, { settings: { exposure: 1, gravity: [0, -20, 0] } });
  Object.assign(written.objects[0]!.components[0]!, { scale: [1, 1, 1], rotation: [0, 0, 0] });
  const after = JSON.stringify(written);
  bridge.compare.mockResolvedValue({ kind: 'scene', before: scene(1), after, lines: [] });
  await panel.refresh();
  await click('Level.scene.json', '.version-file');
  expect(texts('.version-objects tr')).toEqual(['Gravity0, -9.81, 0→0, -20, 0']);
});

it('shows text line by line, also of a scene that cannot be read', async () => {
  const lines: DiffLine[] = [{ kind: 'removed', text: 'old' }];
  bridge.compare.mockResolvedValue({ kind: 'text', lines });
  await panel.refresh();
  await click(NOTES, '.version-file');
  expect(find('.version-lines').textContent).toBe('- old\n');
  bridge.compare.mockResolvedValue({ kind: 'scene', before: scene(1), after: '{', lines });
  await click('Level.scene.json', '.version-file');
  expect(find('.versions-details').textContent).toContain('not a valid file of Easel');
  expect(find('.version-lines').textContent).toBe('- old\n');
});

it('settles the conflicts of a scene by object, and finishes the merge', async () => {
  const merge = { branch: 'swamp', message: "Merge branch 'swamp' into main" };
  state = repository({ merge, files: [{ path: LEVEL, status: 'conflict' }] });
  bridge.compare.mockResolvedValue({ kind: 'scene', before: '', after: '', lines: [] });
  bridge.conflict.mockResolvedValue({
    isText: true,
    base: scene(1),
    ours: scene(2, { speed: 5 }),
    theirs: scene(3),
  });
  await panel.refresh();
  // It is shown right away.
  expect(texts('legend')).toEqual(['Door › Transform › Position']);
  expect(texts('fieldset label')).toEqual(['main2, 0, 0', 'swamp3, 0, 0']);
  expect(message().value).toBe(merge.message);
  expect(commitButton().disabled).toBe(true);
  const resolve = all('.version-conflict button').at(-1) as HTMLButtonElement;
  expect(resolve.disabled).toBe(true);
  find('input[data-side="theirs"]').click();
  expect(resolve.disabled).toBe(false);

  bridge.run.mockImplementationOnce((action) => {
    ran.push(action);
    state = repository({ merge, files: [{ path: LEVEL, status: 'changed' }] });
    return Promise.resolve('Settled.');
  });
  await click('Resolve');
  const [resolved] = ran as { action: string; path: string; contents: string }[];
  expect(resolved).toMatchObject({ action: 'resolve', path: LEVEL });
  const [door] = (JSON.parse(resolved!.contents) as { objects: { components: object[] }[] })
    .objects;
  expect(door!.components).toMatchObject([
    { position: [3, 0, 0] },
    { attributes: { slideSpeed: 5 } },
  ]);

  expect(commitButton().textContent).toBe('Finish Merge');
  await click('Finish Merge');
  expect(ran.at(-1)).toEqual({ action: 'finish-merge', message: merge.message });
});

it('lets a side win if a file cannot be merged, and aborts only after asking', async () => {
  const merge = { branch: 'swamp', message: 'Merge' };
  const files: ChangedFile[] = [{ path: NOTES, status: 'conflict' }];
  state = repository({ merge, files });
  bridge.conflict.mockResolvedValue({ isText: true, base: 'a', ours: 'b', theirs: null });
  await panel.refresh();
  expect(find('.version-conflict').textContent).toContain('swamp deleted this file, and main');
  await click('Delete It, like swamp');
  expect(ran).toEqual([{ action: 'resolve', path: NOTES, side: 'theirs' }]);

  await click('Abort Merge…');
  expect(ran).toHaveLength(1);
  await click('Abort Merge', '.versions-form button');
  expect(ran.at(-1)).toEqual({ action: 'abort-merge' });
});

it('shows the history, and what a commit changed', async () => {
  const commit = (hash: string, subject: string): Commit => {
    return { hash, subject, body: 'Why', author: 'Ada', date: Date.now() };
  };
  const page = Array.from({ length: 50 }, (_, i) => commit(`b${i}`, `Commit ${i}`));
  bridge.history.mockResolvedValueOnce(page).mockResolvedValueOnce([commit('c0', 'First')]);
  bridge.commitFiles.mockResolvedValue([{ path: LEVEL, status: 'deleted' }]);
  await panel.refresh();
  await click('History');
  expect(find('.versions-commit').hidden).toBe(true);
  await click('Show More');
  expect(bridge.history.mock.calls).toEqual([[0], [50]]);
  expect(all('.version-commit')).toHaveLength(51);
  expect(texts('button').some((text) => text === 'Show More')).toBe(false);

  await click('Commit 3', '.version-commit');
  expect(bridge.commitFiles).toHaveBeenCalledWith('b3');
  await click('Level.scene.json', '.version-file');
  expect(bridge.compare).toHaveBeenLastCalledWith(LEVEL, 'b3');
  await click('Commit 3', '.version-commit');
  expect(all('.version-file')).toHaveLength(0);
});

it.each([
  { axis: 'columns', bar: [3, 400], to: { clientX: 150 } },
  { axis: 'rows', bar: [400, 3], to: { clientY: 150 } },
])('remembers the share of the list in $axis when the bar is dragged', ({ axis, bar, to }) => {
  localStorage.clear();
  const property = `--list-${axis}`;
  const body = find('.versions-body');
  const splitter = find('.versions-splitter');
  const size = (width: number, height: number) => () => new DOMRect(0, 0, width, height);
  vi.spyOn(body, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(body, 'clientHeight', 'get').mockReturnValue(1000);
  splitter.getBoundingClientRect = size(bar[0]!, bar[1]!);
  const side = find('.versions-side');
  side.getBoundingClientRect = size(400, 400);
  splitter.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 100, ...to }));
  expect(body.style.getPropertyValue(property)).toBe('45%');
  side.getBoundingClientRect = size(450, 450);
  document.dispatchEvent(new PointerEvent('pointerup'));
  expect(JSON.parse(localStorage.getItem('easel.versions.split')!)).toEqual({ [axis]: 0.45 });

  const next = new VersionControlPanel(bridge, context).element;
  const nextBody = next.querySelector<HTMLElement>('.versions-body')!;
  expect(nextBody.style.getPropertyValue(property)).toBe('45%');
  localStorage.clear();
});

it('does not read anything while it cannot be seen', async () => {
  isShown = false;
  await panel.refresh();
  expect(bridge.read).not.toHaveBeenCalled();
});
