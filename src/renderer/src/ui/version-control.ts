import { AGENT_NAMES, type AgentId } from '../../../shared/claude';
import type { VersionControlBridge } from '../../../shared/ipc';
import { hasObjects, parseSavedScene } from '../../../shared/scene-versions/saved-scene';
import { isImagePath } from '../../../shared/texture-settings';
import {
  HISTORY_PAGE,
  type Author,
  type ChangedFile,
  type Commit,
  type RepositoryState,
  type VersionControlAction,
  type VersionControlState,
} from '../../../shared/version-control';
import { timeAgo } from '../launcher/time-ago';
import { agentOptions, chosenAgent } from './agent-mark';
import { h } from './dom';
import { icon } from './icons';
import { loadingNote } from './loading-note';
import { easelFile, hiddenExtension, isAudioPath } from './project-entries';
import { reasonOf } from './reason-of';
import { button, field } from './settings-dialog';
import { comparisonView, conflictView, type Resolution, type SideNames } from './version-details';
import { versionSplitter } from './version-split';

/** What the panel needs of the rest of the editor. */
export interface VersionControlContext {
  /** The AI currently selected in AI Code. */
  agent(): AgentId;
  /** False while the panel is closed or behind another one, when there is no use in reading Git. */
  isShown(): boolean;
  /** True if the open scene or prefab has changes that are not in its file. */
  isDirty(): boolean;
  save(): Promise<boolean>;
  /** Resolves once the files that save themselves are written. */
  settled(): Promise<void>;
  /** Runs something that can change any file. See `ProjectController.replaceFiles`. */
  replaceFiles(action: () => Promise<string>): Promise<string>;
  /** @param path Relative to the project. */
  openInCodeEditor(path: string): Promise<void>;
}

/** A file to show the changes of. The commit is null for changes that are not committed. */
interface Selection {
  path: string;
  commit: string | null;
}

type Tab = 'changes' | 'history';

/** These leave the files of the project as they are. */
const KEEPS_FILES: readonly VersionControlAction['action'][] = ['init', 'create-branch', 'push'];

/**
 * The Version Control panel: what changed in the project, its branches and its history. Git does the
 * work, in the main process; scenes and prefabs are compared and merged by object.
 */
export class VersionControlPanel {
  readonly element = h('div', { class: 'versions', attrs: { tabindex: '-1' } });

  private state: VersionControlState | null = null;
  private busy = false;
  /** What lies over the files while a server is asked. */
  private waiting: HTMLElement | null = null;
  private tab: Tab = 'changes';
  /** Files the user does not want in the next commit. */
  private readonly excluded = new Set<string>();
  private selection: Selection | null = null;
  /** What the details were made from, to keep them, and the choices in them, if it is the same. */
  private shownDetails = '';

  private commits: Commit[] = [];
  private hasMoreCommits = false;
  /** The open commit when the history was read. Undefined if it was not. */
  private historyOf: string | null | undefined;
  private openCommit: { hash: string; files: ChangedFile[] } | null = null;

  private refreshing: Promise<void> | null = null;
  private isStale = false;
  private agents: AgentId[] | null = null;
  private preferredAgent: AgentId | null = null;
  private generating = false;
  private draftChanged = false;

  private readonly header = h('div', { class: 'versions-header' });
  private readonly uncommitButton = button('Uncommit Last…', () => this.askToUncommit());
  /** A question or form about what a button of the header does. */
  private readonly form = h('div', { class: 'versions-form', attrs: { hidden: '' } });
  private readonly notice = h('p', { class: 'versions-notice' });
  private readonly nameInput = h('input', { attrs: { autocomplete: 'name' } });
  private readonly emailInput = h('input', { attrs: { type: 'email', autocomplete: 'email' } });
  private readonly authorFields = h(
    'div',
    { class: 'versions-author' },
    h('p', { text: 'Git does not know who you are yet. It saves this in every commit:' }),
    field('Name', this.nameInput),
    field('Email', this.emailInput),
  );
  private readonly tabs = h('div', { class: 'versions-tabs', attrs: { role: 'tablist' } });
  private readonly list = h('div', { class: 'versions-list', attrs: { role: 'tabpanel' } });
  private readonly message = h('textarea', {
    attrs: { rows: '3', placeholder: 'What did you change?', 'aria-label': 'Commit message' },
  });
  private readonly commitButton = button('Commit', () => void this.commit());
  private readonly agent = h('select', { attrs: { 'aria-label': 'AI for commit messages' } });
  private readonly generate = button('Generate', () => void this.generateMessage());
  private readonly generation = h('div', { class: 'versions-generate' }, this.generate, this.agent);
  private readonly commitForm = h(
    'div',
    { class: 'versions-commit' },
    this.message,
    this.generation,
    this.commitButton,
  );
  private readonly details = h('div', { class: 'versions-details' });
  private readonly side = h(
    'div',
    { class: 'versions-side' },
    this.tabs,
    this.list,
    this.commitForm,
  );
  private readonly body = h('div', { class: 'versions-body' }, this.side, this.details);
  private readonly status = h('p', { attrs: { role: 'status' } });
  private readonly alert = h('p', { class: 'missing', attrs: { role: 'alert' } });

  constructor(
    private readonly bridge: VersionControlBridge | undefined,
    private readonly context: VersionControlContext,
  ) {
    this.commitButton.classList.add('primary');
    this.agent.addEventListener('change', () => {
      this.preferredAgent = chosenAgent(this.agent);
      this.updateGenerator();
    });
    this.message.addEventListener('input', () => {
      this.draftChanged = true;
      this.updateGenerator();
    });
    this.side.after(versionSplitter(this.body, this.side));
    this.message.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      if (!this.commitButton.disabled) this.commitButton.click();
    });
    this.element.append(
      this.header,
      this.form,
      this.notice,
      this.authorFields,
      this.body,
      h('div', { class: 'versions-footer' }, this.alert, this.status),
    );
    this.render();
  }

  /** Reads what changed, if the panel can be seen. */
  refresh(): Promise<void> {
    // Half of a merge is of no use to anyone. It is read once that is done.
    if (!this.bridge || this.busy || !this.context.isShown()) return Promise.resolve();
    return this.readAgain();
  }

  private readAgain(): Promise<void> {
    // What is being read may be from before the change, so once more after it.
    this.isStale = true;
    this.refreshing ??= this.readUntilFresh().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /** Call when the open scene got unsaved changes, or has none anymore. */
  updateDirty(): void {
    this.updateCommitButton();
  }

  private async readUntilFresh(): Promise<void> {
    while (this.isStale) {
      this.isStale = false;
      try {
        await this.read(this.bridge!);
      } catch (error) {
        this.fail(error);
      }
    }
  }

  private async read(bridge: VersionControlBridge): Promise<void> {
    const state = await bridge.read();
    const isSame = JSON.stringify(state) === JSON.stringify(this.state);
    const previousMerge = this.repository?.merge;
    this.state = state;
    if (state.kind === 'repository') {
      const { files, merge } = state;
      if (!merge && files.length && !this.agents) {
        const installed = await bridge.commitAgents().catch((): AgentId[] => []);
        this.agents = installed;
        this.agent.replaceChildren(...agentOptions((agent) => installed.includes(agent)));
      }
      if (this.agents?.length && !this.generating) {
        const preferred = this.preferredAgent ?? this.context.agent();
        this.agent.value = this.agents.includes(preferred) ? preferred : this.agents[0]!;
        this.updateGenerator();
      }
      for (const path of this.excluded) {
        if (!files.some((file) => file.path === path)) this.excluded.delete(path);
      }
      // Git prepared a message, which the user can still change.
      if (merge && !previousMerge && !this.message.value) this.message.value = merge.message;
      // Its conflicts are settled there, also if the history was open.
      if (merge && !previousMerge) this.tab = 'changes';
      if (!merge && previousMerge && this.message.value === previousMerge.message) {
        this.message.value = '';
      }
      const { selection } = this;
      if (selection?.commit === null && !files.some(({ path }) => path === selection.path)) {
        this.selection = null;
      }
      const conflict = files.find(({ status }) => status === 'conflict');
      if (merge && !previousMerge && conflict) this.selection = null;
      if (!this.selection && conflict) this.selection = { path: conflict.path, commit: null };
    }
    const isOld = this.tab === 'history' && this.historyOf !== this.repository?.commit;
    if (isOld) await this.readHistory(bridge);
    if (!isSame || isOld) this.render();
    await this.showDetails();
  }

  private get repository(): RepositoryState | null {
    return this.state?.kind === 'repository' ? this.state : null;
  }

  // --- Doing things ------------------------------------------------------------------------------

  /** Resolves to whether it was done. The user is told what happened. */
  private async run(action: VersionControlAction, warnings: string[] = []): Promise<boolean> {
    return this.whileBusy(async (bridge) => {
      // These wait for a server, which can take a while.
      if (action.action === 'push') this.showWaiting('Pushing…');
      if (action.action === 'pull') this.showWaiting('Pulling…');
      const act = (): Promise<string> => bridge.run(action);
      let message: string;
      if (KEEPS_FILES.includes(action.action)) {
        await this.context.settled();
        message = await act();
      } else message = await this.context.replaceFiles(act);
      this.status.textContent = [message, ...warnings].join('\n');
    });
  }

  private async whileBusy(work: (bridge: VersionControlBridge) => Promise<void>): Promise<boolean> {
    if (!this.bridge || this.busy) return false;
    const focused = this.focusedKey();
    this.setBusy(true);
    this.alert.textContent = '';
    this.status.textContent = 'Working…';
    let isDone = true;
    try {
      await work(this.bridge);
    } catch (error) {
      isDone = false;
      this.fail(error);
    }
    await this.readAgain();
    this.setBusy(false);
    // Also if nothing changed, so that the branch in the list is the open one again.
    this.render();
    if (focused !== null) this.focusOn(focused);
    return isDone;
  }

  private showWaiting(text: string): void {
    this.status.textContent = text;
    this.waiting = loadingNote();
    this.body.append(this.waiting);
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    if (busy) this.draftChanged = true;
    if (!busy) this.waiting?.remove();
    this.element.inert = busy;
    this.element.setAttribute('aria-busy', String(busy));
  }

  private fail(error: unknown): void {
    this.status.textContent = '';
    this.alert.textContent = reasonOf(error);
  }

  private author(): { author?: Author } {
    if (this.repository?.author) return {};
    return { author: { name: this.nameInput.value, email: this.emailInput.value } };
  }

  /** Generating a draft leaves the panel usable. Never replace edits or use a stale selection. */
  private async generateMessage(): Promise<void> {
    const state = this.repository;
    if (!this.bridge || !state || state.merge || this.generate.disabled) return;
    const paths = this.chosen(state);
    if (!paths.length) return;
    this.generating = true;
    this.draftChanged = false;
    this.updateGenerator();
    this.alert.textContent = this.status.textContent = '';
    const current = (): boolean => {
      const now = this.repository;
      return (
        !this.draftChanged &&
        !this.message.value.trim() &&
        !!now &&
        !now.merge &&
        !now.blocked &&
        state.commit === now.commit &&
        state.branch === now.branch &&
        JSON.stringify(paths) === JSON.stringify(this.chosen(now))
      );
    };
    try {
      await this.context.settled();
      if (!current()) return;
      const subject = await this.bridge.commitMessage(chosenAgent(this.agent), paths);
      if (!current()) return;
      this.message.value = subject;
      if (
        this.context.isShown() &&
        this.tab === 'changes' &&
        document.activeElement === document.body
      ) {
        this.message.focus();
      }
    } catch (error) {
      if (current()) this.fail(error);
    } finally {
      this.generating = false;
      this.updateGenerator();
    }
  }

  private updateGenerator(): void {
    const name = AGENT_NAMES[chosenAgent(this.agent)];
    const hasText = this.message.value.trim() !== '';
    this.agent.disabled = this.generating || !this.agents?.length;
    this.generate.disabled = this.agent.disabled || hasText;
    this.generate.title = !this.agents?.length
      ? 'Install Claude Code or Codex to generate a commit message'
      : hasText
        ? 'Clear the message to generate a new one'
        : `Generate a commit message with ${name} from checked file names and short excerpts on disk`;
    const label = this.generating ? 'Generating…' : 'Generate';
    if (!this.generate.firstElementChild || this.generate.textContent !== label) {
      this.generate.setAttribute('aria-busy', String(this.generating));
      this.generate.replaceChildren(icon(this.generating ? 'spinner' : 'sparkle'), label);
    }
  }

  private async commit(): Promise<void> {
    const state = this.repository;
    if (!state) return;
    const message = this.message.value;
    if (message.trim() === '') {
      this.fail('Describe the changes in a message first.');
      this.message.focus();
      return;
    }
    const chosen = this.chosen(state);
    const isDone = await this.whileBusy(async (bridge) => {
      const files = this.context.isDirty() ? [...chosen, ...(await this.save(bridge))] : chosen;
      await this.context.settled();
      this.status.textContent = await bridge.run(
        state.merge
          ? { action: 'finish-merge', message, ...this.author() }
          : { action: 'commit', message, paths: files, ...this.author() },
      );
    });
    if (isDone) {
      this.message.value = '';
      this.updateGenerator();
    }
  }

  /** Saves the open scene. Resolves to the files that had no changes before. */
  private async save(bridge: VersionControlBridge): Promise<string[]> {
    const changed = async (): Promise<string[]> => {
      await this.context.settled();
      const state = await bridge.read();
      return state.kind === 'repository' ? state.files.map(({ path }) => path) : [];
    };
    const before = await changed();
    if (!(await this.context.save())) throw new Error('Nothing was committed: it was not saved.');
    if (this.context.isDirty()) throw new Error('Leave prefab mode to save the open scene first.');
    return (await changed()).filter((path) => !before.includes(path));
  }

  /** The files that go into the next commit. */
  private chosen({ files }: RepositoryState): string[] {
    return files.map(({ path }) => path).filter((path) => !this.excluded.has(path));
  }

  // --- Showing it --------------------------------------------------------------------------------

  private render(): void {
    const { state } = this;
    const repository = this.repository;
    this.header.hidden = !repository;
    this.body.hidden = !repository;
    this.authorFields.hidden = !repository || repository.author !== null;
    this.notice.hidden = false;
    if (!this.bridge) this.notice.textContent = 'Version control needs the desktop app.';
    else if (!state) this.notice.textContent = 'Looking for changes…';
    else if (state.kind === 'unavailable') this.notice.textContent = state.message;
    else if (state.kind === 'none') {
      this.notice.replaceChildren(
        'Keep the versions of this project, see what changed and try things out in a branch. They are saved on this computer, with Git. ',
        button('Start Version Control', () => void this.run({ action: 'init' })),
      );
    } else this.renderRepository(state);
  }

  private renderRepository(state: RepositoryState): void {
    const { merge, blocked, branch } = state;
    this.renderHeader(state);
    if (blocked !== null) this.notice.textContent = blocked;
    else if (merge) {
      const open = state.files.filter(({ status }) => status === 'conflict').length;
      const next =
        open === 0
          ? 'All conflicts are settled. Finish the merge to commit it.'
          : `Settle the conflict in ${open === 1 ? '1 file' : `${open} files`} to finish it.`;
      this.notice.textContent = `Merging ${merge.branch} into ${branch ?? 'the open commit'}. ${next}`;
    } else if (branch === null) {
      this.notice.textContent =
        'No branch is open, so new commits are easily lost. Make a branch for them first.';
    } else this.notice.hidden = true;

    const names = { changes: `Changes (${state.files.length})`, history: 'History' };
    this.keepingFocus(() => {
      const tabs = (['changes', 'history'] as const).map((tab) => {
        const element = button(names[tab], () => this.openTab(tab));
        element.setAttribute('role', 'tab');
        element.setAttribute('aria-selected', String(tab === this.tab));
        element.dataset['key'] = tab;
        return element;
      });
      this.tabs.replaceChildren(...tabs);
      this.list.replaceChildren(
        ...(this.tab === 'changes' ? this.changesList(state) : this.historyList()),
      );
    });
    this.commitForm.hidden = this.tab !== 'changes' || blocked !== null;
    this.markSelection();
    this.updateCommitButton();
  }

  private renderHeader(state: RepositoryState): void {
    const { branches, branch, merge, blocked } = state;
    const canChange = !merge && blocked === null;
    const select = h('select', { title: 'Switch to another branch', dataset: { key: 'branch' } });
    select.setAttribute('aria-label', 'Branch');
    const own = branches.filter(({ localName }) => localName === null);
    if (branch === null) {
      select.add(new Option(`No branch (${state.commit?.slice(0, 7) ?? 'empty'})`, ''));
    } else if (!own.some(({ name }) => name === branch)) select.add(new Option(branch, branch));
    for (const { name } of own) select.add(new Option(name, name));
    const others = branches.filter(
      ({ localName }) => localName !== null && !own.some(({ name }) => name === localName),
    );
    if (others.length > 0) {
      const options = others.map(({ name }) => new Option(name, name));
      select.append(h('optgroup', { attrs: { label: 'From a server' } }, ...options));
    }
    select.value = branch ?? '';
    select.disabled = !canChange;
    select.addEventListener('change', () => {
      void this.run({ action: 'switch', branch: select.value });
    });

    const create = button('New Branch…', () => this.askForBranch());
    const mergeButton = button('Merge…', () => this.askWhatToMerge(state));
    const abort = button('Abort Merge…', () => this.askToAbort(state));
    create.disabled = !canChange;
    mergeButton.disabled = !canChange || branches.every(({ name }) => name === branch);
    abort.disabled = blocked !== null;
    const refresh = button('', () => {
      this.agents = null;
      this.alert.textContent = this.status.textContent = '';
      void this.refresh();
    });
    refresh.className = 'icon-button';
    refresh.title = 'Look for changes';
    refresh.setAttribute('aria-label', refresh.title);
    refresh.append(icon('rotate'));
    const server = merge
      ? [abort]
      : [create, mergeButton, this.uncommitButton, ...this.serverButtons(state)];
    this.keepingFocus(() => this.header.replaceChildren(select, ...server, refresh));
  }

  private serverButtons({ upstream, branch, commit, blocked }: RepositoryState): HTMLElement[] {
    const { ahead = 0, behind = 0, name = 'the server' } = upstream ?? {};
    const pull = button(behind > 0 ? `Pull (${behind})` : 'Pull', () => {
      void this.run({ action: 'pull', ...this.author() });
    });
    pull.title = `Get the new commits of ${name} and merge them into the open branch`;
    const push = button(ahead > 0 ? `Push (${ahead})` : 'Push', () => {
      void this.run({ action: 'push' });
    });
    push.title = `Send the commits of the open branch to ${name}`;
    for (const [key, control] of Object.entries({ pull, push })) {
      control.dataset['key'] = key;
      control.disabled = blocked !== null || branch === null || commit === null;
    }
    return [pull, push];
  }

  /** Lists are made anew when something changed. The keyboard stays on the same thing. */
  private keepingFocus(update: () => void): void {
    const key = this.focusedKey();
    update();
    if (key !== null && !this.element.contains(document.activeElement)) this.focusOn(key);
  }

  /** What the keyboard is on. Null if that is not in the panel. */
  private focusedKey(): string | null {
    const { activeElement } = document;
    if (!(activeElement instanceof HTMLElement) || !this.element.contains(activeElement)) {
      return null;
    }
    return activeElement.dataset['key'] ?? '';
  }

  /** Moves the keyboard to something, or to the panel if it is gone. */
  private focusOn(key: string): void {
    const keyed = [...this.element.querySelectorAll<HTMLElement>('[data-key]')];
    keyed.find((element) => element.dataset['key'] === key)?.focus();
    if (!this.element.contains(document.activeElement)) this.element.focus();
  }

  private openTab(tab: Tab): void {
    this.tab = tab;
    this.render();
    void this.refresh();
  }

  // --- Forms of the header -----------------------------------------------------------------------

  private showForm(submit: string, action: () => Promise<boolean>, ...content: Node[]): void {
    const ok = h('button', { class: 'primary', text: submit, attrs: { type: 'submit' } });
    const close = (): void => {
      this.form.hidden = true;
      this.form.replaceChildren();
    };
    const form = h('form', {}, ...content, ok, button('Cancel', close));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void action().then((isDone) => isDone && close());
    });
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    });
    this.form.replaceChildren(form);
    this.form.hidden = false;
    form.querySelector<HTMLElement>('input, select, button')?.focus();
  }

  private askForBranch(): void {
    const name = h('input', { attrs: { placeholder: 'new-level', required: '' } });
    const create = (): Promise<boolean> => this.run({ action: 'create-branch', name: name.value });
    this.showForm('Create and Switch', create, field('Name of the new branch', name));
  }

  private askWhatToMerge({ branches, branch }: RepositoryState): void {
    const select = h('select');
    for (const { name } of branches) if (name !== branch) select.add(new Option(name, name));
    const merge = (): Promise<boolean> =>
      this.run({ action: 'merge', branch: select.value, ...this.author() });
    this.showForm('Merge', merge, field(`Merge into ${branch ?? 'the open commit'}`, select));
  }

  private askToAbort({ merge }: RepositoryState): void {
    const text = `Go back to before the merge of ${merge?.branch}? What you decided is lost.`;
    this.showForm('Abort Merge', () => this.run({ action: 'abort-merge' }), h('p', { text }));
  }

  private askToUncommit(): void {
    const { branch, commit } = this.repository ?? {};
    if (!branch || !commit) return;
    const question = `Uncommit ${commit.slice(0, 7)} on ${branch}? Its files will stay on disk as checked changes. You can edit the message and uncheck files before committing again.`;
    this.showForm(
      'Uncommit',
      async () => {
        const done = await this.whileBusy(async (bridge) => {
          await this.context.settled();
          const problem = this.uncommitProblem();
          if (problem) throw new Error(problem);
          const message = await bridge.run({ action: 'uncommit', branch, commit });
          this.message.value ||= message;
          this.excluded.clear();
          this.selection = null;
          this.closeCommit();
          this.tab = 'changes';
          this.status.textContent =
            'Uncommitted the last commit. Review the checked files and message.';
        });
        if (done) this.message.focus();
        return done;
      },
      h('p', { text: question }),
    );
    this.form.querySelector<HTMLElement>('button[type="button"]')?.focus();
  }

  private askToDiscard(files: readonly ChangedFile[]): void {
    if (files.length === 0) {
      this.fail('Check the files to discard the changes of.');
      return;
    }
    const paths = files.map(({ path }) => path);
    const what = files.length === 1 ? paths[0]! : `${files.length} files`;
    const deleted = files.filter(({ status }) => status === 'added').length;
    const gone =
      deleted === 0
        ? ''
        : files.length === 1
          ? ' It was never committed, so the file is deleted.'
          : ` Those that were never committed are deleted: ${deleted} of them.`;
    const rows = files.map(({ path, status }) =>
      h('li', { text: status === 'added' ? `${path} (deleted)` : path }),
    );
    this.showForm(
      'Discard',
      () => this.run({ action: 'discard', paths }),
      h('p', { text: `Discard the changes to ${what}?${gone} This cannot be undone.` }),
      ...(files.length > 1 ? [h('ul', { class: 'versions-discard' }, ...rows)] : []),
    );
    // Enter must not be enough to lose something.
    this.form.querySelector<HTMLElement>('button[type="button"]')?.focus();
  }

  // --- Changes -----------------------------------------------------------------------------------

  private changesList({ files, merge, blocked }: RepositoryState): HTMLElement[] {
    const canDiscard = !merge && blocked === null;
    if (files.length === 0) {
      const text = merge ? 'The merge changes no files.' : 'Nothing changed since the last commit.';
      return [h('p', { class: 'empty-state', text })];
    }
    const boxes = files.map(({ path }) => {
      const box = h('input', { attrs: { type: 'checkbox', 'aria-label': `Commit ${path}` } });
      box.checked = !this.excluded.has(path);
      box.addEventListener('change', () => {
        if (box.checked) this.excluded.delete(path);
        else this.excluded.add(path);
        updateAll();
        this.updateCommitButton();
      });
      box.dataset['key'] = `choose ${path}`;
      return box;
    });
    const all = h('input', { attrs: { type: 'checkbox' }, dataset: { key: 'choose all' } });
    const updateAll = (): void => {
      const count = boxes.filter((box) => box.checked).length;
      all.checked = count === boxes.length;
      all.indeterminate = count > 0 && !all.checked;
    };
    all.addEventListener('change', () => {
      for (const { path } of files) {
        if (all.checked) this.excluded.delete(path);
        else this.excluded.add(path);
      }
      for (const box of boxes) box.checked = all.checked;
      this.updateCommitButton();
    });
    updateAll();
    const rows = files.map((file, i) =>
      h(
        'li',
        {},
        !merge && boxes[i],
        this.fileButton(file, null),
        canDiscard && this.discardButton(file),
      ),
    );
    const discard = button('Discard Checked…', () => {
      this.askToDiscard(files.filter(({ path }) => !this.excluded.has(path)));
    });
    discard.dataset['key'] = 'discard checked';
    // A merge takes along everything that it changed.
    const chooseAll = h(
      'div',
      { class: 'versions-choose' },
      h('label', { class: 'versions-all' }, all, 'All files'),
      canDiscard && discard,
    );
    const note = 'New files are not part of the merge. Commit them afterwards.';
    return [
      ...(merge ? [] : [chooseAll]),
      h('ul', {}, ...rows),
      ...(merge && files.some(({ isNew }) => isNew) ? [h('p', { class: 'dim', text: note })] : []),
    ];
  }

  private discardButton(file: ChangedFile): HTMLElement {
    const discard = button('', () => this.askToDiscard([file]));
    discard.className = 'icon-button version-discard';
    discard.title = `Discard changes to ${file.path}…`;
    discard.setAttribute('aria-label', discard.title);
    discard.dataset['key'] = `discard ${file.path}`;
    discard.append(icon('back'));
    return discard;
  }

  private fileButton(file: ChangedFile, commit: string | null): HTMLElement {
    const { path, status, isNew } = file;
    const parts = path.split('/');
    const row = button('', () => this.select({ path, commit }));
    row.className = 'version-file';
    row.title = path;
    row.dataset['key'] = fileKey({ path, commit });
    const label = isNew ? 'new' : status;
    const name = parts.pop()!;
    // The icon says most of what the extension does.
    const extension = hiddenExtension(name) || (/.\.[^.]+$/.exec(name)?.[0].slice(1) ?? '');
    row.append(
      fileIcon(path),
      h(
        'span',
        { class: 'version-name' },
        name.slice(0, name.length - extension.length),
        extension !== '' && h('span', { class: 'dim', text: extension }),
      ),
      h('span', { class: 'version-folder dim', text: parts.join('/') }),
      h('span', { class: `version-kind ${status}`, text: label }),
    );
    return row;
  }

  private updateCommitButton(): void {
    const state = this.repository;
    if (!state) return;
    const isDirty = this.context.isDirty();
    const count = this.chosen(state).length;
    this.generation.hidden = !!state.merge || count === 0;
    this.updateGenerator();
    const hasConflicts = state.files.some(({ status }) => status === 'conflict');
    const what = state.merge
      ? 'Finish Merge'
      : isDirty && count === 0
        ? 'Commit'
        : `Commit ${count === 1 ? '1 File' : `${count} Files`}`;
    this.commitButton.textContent = isDirty ? `Save and ${what}` : what;
    this.commitButton.disabled = state.merge ? hasConflicts : count === 0 && !isDirty;
    const reason = this.uncommitProblem();
    this.uncommitButton.disabled = reason !== null;
    this.uncommitButton.title =
      reason ?? 'Bring the last commit back to Changes and keep its files on disk';
  }

  private uncommitProblem(): string | null {
    const state = this.repository;
    if (!state?.branch || !state.commit) return 'Open a branch with a commit first.';
    if (state.blocked) return state.blocked;
    if (state.merge) return 'Finish or abort the merge first.';
    if (this.context.isDirty() || state.files.length) {
      return 'Uncommit requires a clean repository and no unsaved changes.';
    }
    if (state.upstream?.ahead === 0) return 'The last commit is already on the server.';
    return null;
  }

  // --- History -----------------------------------------------------------------------------------

  private async readHistory(bridge: VersionControlBridge): Promise<void> {
    const { commit = null } = this.repository ?? {};
    const commits = await bridge.history(0);
    this.commits = commits;
    this.hasMoreCommits = commits.length === HISTORY_PAGE;
    this.historyOf = commit;
    if (!commits.some(({ hash }) => hash === this.openCommit?.hash)) this.closeCommit();
  }

  private closeCommit(): void {
    this.openCommit = null;
    if (this.selection?.commit) this.selection = null;
  }

  private historyList(): HTMLElement[] {
    if (this.historyOf === undefined) {
      return [loadingNote('Reading the history…')];
    }
    if (this.commits.length === 0) {
      return [h('p', { class: 'empty-state', text: 'There are no commits yet.' })];
    }
    const rows = this.commits.map((commit) => {
      const isOpen = this.openCommit?.hash === commit.hash;
      const row = button('', () => void this.toggleCommit(commit.hash));
      row.className = 'version-commit';
      row.dataset['key'] = commit.hash;
      row.setAttribute('aria-expanded', String(isOpen));
      const time = h('time', {
        text: timeAgo(commit.date),
        title: new Date(commit.date).toLocaleString(),
      });
      row.append(
        icon('caret'),
        h('strong', { text: commit.subject || 'No message' }),
        h('span', { class: 'dim' }, `${commit.author}, `, time, ` · ${commit.hash.slice(0, 7)}`),
      );
      return h(
        'li',
        { class: isOpen ? 'version-open' : '' },
        row,
        isOpen && this.commitView(commit, this.openCommit!.files),
      );
    });
    const more = button('Show More', () => void this.showMoreCommits());
    more.dataset['key'] = 'more';
    return [h('ul', {}, ...rows), ...(this.hasMoreCommits ? [more] : [])];
  }

  private commitView({ body, hash }: Commit, files: readonly ChangedFile[]): HTMLElement {
    const rows = files.map((file) => h('li', {}, this.fileButton(file, hash)));
    const count = files.length === 1 ? '1 file' : `${files.length} files`;
    return h(
      'div',
      { class: 'version-commit-files' },
      body !== '' && h('p', { class: 'version-message', text: body }),
      files.length > 0 && h('p', { class: 'version-count dim', text: count }),
      files.length > 0
        ? h('ul', {}, ...rows)
        : h('p', { class: 'dim', text: 'It changed no files of this project.' }),
    );
  }

  private async toggleCommit(hash: string): Promise<void> {
    if (this.openCommit?.hash === hash) this.closeCommit();
    else {
      try {
        const files = await this.bridge!.commitFiles(hash);
        this.closeCommit();
        this.openCommit = { hash, files };
      } catch (error) {
        return this.fail(error);
      }
    }
    this.render();
    await this.showDetails();
  }

  private async showMoreCommits(): Promise<void> {
    const known = this.commits;
    try {
      const more = await this.bridge!.history(known.length);
      if (known !== this.commits) return;
      this.commits = [...known, ...more];
      this.hasMoreCommits = more.length === HISTORY_PAGE;
      this.render();
      // The button moved away from under the keyboard.
      if (more[0]) this.focusOn(more[0].hash);
    } catch (error) {
      this.fail(error);
    }
  }

  // --- Details of a file -------------------------------------------------------------------------

  private select(selection: Selection): void {
    this.selection = selection;
    this.markSelection();
    void this.showDetails();
  }

  private markSelection(): void {
    const key = this.selection && fileKey(this.selection);
    for (const row of this.list.querySelectorAll<HTMLElement>('.version-file')) {
      row.setAttribute('aria-current', String(row.dataset['key'] === key));
    }
  }

  private async showDetails(): Promise<void> {
    const { selection } = this;
    const state = this.repository;
    if (!state || !this.bridge) return;
    if (!selection) {
      this.shownDetails = '';
      const text = 'Choose a file to see what changed in it.';
      this.details.replaceChildren(h('p', { class: 'empty-state', text }));
      return;
    }
    const { path, commit } = selection;
    const file = commit === null ? state.files.find((f) => f.path === path) : undefined;
    const isConflict = file?.status === 'conflict';
    let content: HTMLElement[];
    let key: string;
    try {
      const [comparison, versions] = await Promise.all([
        this.bridge.compare(path, commit),
        isConflict ? this.bridge.conflict(path) : null,
      ]);
      key = JSON.stringify([selection, comparison, versions, state.branch]);
      // Another file was chosen meanwhile, or this one is shown as it is already.
      if (this.selection !== selection || key === this.shownDetails) return;
      const names: SideNames = {
        ours: state.branch ?? 'the open commit',
        theirs: state.merge?.branch ?? 'the other branch',
      };
      const conflict =
        versions &&
        conflictView(versions, names, {
          resolve: (resolution) => void this.resolve(path, resolution),
          openInCodeEditor: () => void this.context.openInCodeEditor(path),
        });
      // A scene with a conflict is on disk as it was, unless someone changed it since.
      const isEdited =
        conflict !== null &&
        comparison.kind === 'scene' &&
        comparison.lines.length > 0 &&
        parseSavedScene(comparison.after ?? '') !== null;
      const warning = 'This file was changed since the merge began. Resolving it undoes that:';
      const isShown = !conflict || !hasObjects(path) || isEdited;
      content = [
        ...(conflict ? [conflict] : []),
        ...(isEdited ? [h('p', { class: 'missing', text: warning })] : []),
        ...(isShown ? [comparisonView(comparison)] : []),
      ];
    } catch (error) {
      if (this.selection !== selection) return;
      key = '';
      content = [h('p', { class: 'missing', text: reasonOf(error) })];
    }
    const isOther = this.details.dataset['file'] !== fileKey(selection);
    this.shownDetails = key;
    this.details.dataset['file'] = fileKey(selection);
    this.details.replaceChildren(h('h3', { text: path }), ...content);
    if (isOther) this.details.scrollTop = 0;
  }

  private async resolve(path: string, resolution: Resolution): Promise<void> {
    const { warnings = [], ...how } = resolution ?? {};
    if (!(await this.run({ action: 'resolve', path, ...how }, warnings))) return;
    const next = this.repository?.files.find(({ status }) => status === 'conflict');
    if (next) this.select({ path: next.path, commit: null });
  }
}

function fileKey({ path, commit }: Selection): string {
  return `${commit ?? 'changes'} ${path}`;
}

/** The icon that the Project panel has for a file, also for one that is not there anymore. */
function fileIcon(path: string): SVGSVGElement {
  const own = easelFile(path)?.icon;
  if (own) {
    const picture = icon(own);
    if (own === 'prefab') picture.classList.add('prefab');
    return picture;
  }
  if (/\.(?:[cm]?[jt]s|rs)$/.test(path)) return icon('script');
  if (isImagePath(path)) return icon('image');
  return icon(isAudioPath(path) ? 'sound' : 'file');
}
