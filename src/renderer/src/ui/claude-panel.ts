import {
  AGENT_EFFORTS,
  AGENT_NAMES,
  AGENTS,
  DEFAULT_NEW_CHAT_OPTIONS,
  EFFORT_NAMES,
  PROGRAM_NAMES,
  type AgentId,
  type Chat,
  type ChatItem,
  type ChatMessage,
  type ChatOptions,
  type ChatPermission,
  type ChatState,
  type ChatSummary,
  type ChatUpdate,
  type ClaudeEffort,
  type ClaudeModel,
  type ClaudeState,
  type HistoryPoint,
  type NewChatOptions,
  type PauseAnswer,
  type PermissionAnswer,
  type ProjectHistory,
} from '../../../shared/claude';
import type { TaskList } from '../../../shared/claude-tasks';
import type { ClaudeBridge } from '../../../shared/ipc';
import { timeAgo } from '../launcher/time-ago';
import { agentMark, agentOptions, chosenAgent } from './agent-mark';
import { HistoryView } from './claude-history';
import { renderItem, shortPath, type MessageContext } from './claude-messages';
import { countdown, describePause } from './claude-pause';
import { renderRequest } from './claude-requests';
import { TasksView } from './claude-tasks';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { reasonOf } from './reason-of';
import { button } from './settings-dialog';

/** What the panel needs of the rest of the editor. */
export interface ClaudeContext {
  /** False while the panel is closed or behind another one. */
  isShown(): boolean;
  /** What is open and selected in a few words, for the user. */
  label(): string;
  /** The same for Claude, once everything that saves itself is written. */
  describe(): Promise<Omit<ChatMessage, 'text'>>;
  /** @param path Relative to the project. */
  openInCodeEditor(path: string): Promise<void>;
  /**
   * Runs something that can replace any file of the project, once what is open is saved. Rejects
   * if it cannot be saved.
   */
  replaceFiles<T>(action: () => Promise<T>): Promise<T>;
  notify(message: string): void;
  /** Remembers what new chats of the project begin with. */
  saveNewChat(options: NewChatOptions): void;
  /** Remembers a message that was not sent yet, or that there is none. */
  saveDraft(text: string): void;
}

const INSTALLATIONS: Readonly<Record<AgentId, { page: string; signIn: string }>> = {
  claude: { page: 'https://code.claude.com/docs/en/setup', signIn: 'claude' },
  chatgpt: { page: 'https://developers.openai.com/codex/cli', signIn: 'codex login' },
};
/** How many chats are listed below an empty one. */
const RECENT_CHATS = 5;
/** How far from the end still counts as reading the end, in pixels. */
const END_MARGIN = 40;

const STATE_TEXTS: Record<ChatState, string> = {
  idle: '',
  running: 'is working…',
  waiting: 'waits for your answer.',
};

/** What a new chat says that it can do. */
const ABILITIES: readonly [IconName, string][] = [
  ['gameObject', 'Change the open scene'],
  ['prefab', 'Make prefabs'],
  ['script', 'Write scripts and UI'],
  ['play', 'Play the game to look for errors'],
];

/**
 * The AI Code panel: chats in which Claude or ChatGPT works on the project. Their programs run in the
 * main process, which also keeps the chats.
 */
export class ClaudePanel {
  readonly element = h('div', { class: 'claude', attrs: { tabindex: '-1' } });

  /** Null until it was read which programs are there. */
  private state: ClaudeState | null = null;
  private readonly chats = new Map<string, ChatSummary>();
  /** The open chat. Null for a new one that has no messages yet. */
  private chat: Chat | null = null;
  /** What was chosen last, in any chat. */
  private lastChosen: NewChatOptions = DEFAULT_NEW_CHAT_OPTIONS;
  /** Those whose program is asked for its models, or was. */
  private readonly askedForModels = new Set<AgentId>();
  private view: 'chat' | 'chats' | 'tasks' | 'history' = 'chat';
  /** The chat in the list that the user is asked about. */
  private deleting: string | null = null;
  private isSending = false;
  /** While the files of the project are replaced by those of another version. */
  private isGoingBack = false;
  private reading: Promise<void> | null = null;
  private areTasksStarted = false;

  private readonly items = new Map<string, HTMLElement>();
  private readonly requests = new Map<string, HTMLElement>();
  private readonly toggled = new Map<string, boolean>();
  /** The requests that the user was told about while the panel was closed. */
  private readonly announced = new Set<string>();
  /** Whether to keep showing the end while more is said. */
  private isAtEnd = true;

  private readonly headerIcon = h('span', { class: 'claude-agent-slot' });
  private readonly title = h('h2');
  /** Instead of the title while something else than the chat is shown. */
  private readonly backName = h('span');
  private readonly backButton = button('', () => this.goToChat());
  private readonly listButton = button('Chats', () => {
    this.showView(this.view === 'chats' ? 'chat' : 'chats');
  });
  private readonly tasksButton = button('Tasks', () => {
    this.showView(this.view === 'tasks' ? 'chat' : 'tasks');
  });
  private readonly historyButton = button('History', () => {
    this.showView(this.view === 'history' ? 'chat' : 'history');
  });
  private readonly newButton = button('New Chat', () => this.newChat());
  private readonly notice = h('div', { class: 'claude-missing' });
  private readonly list = h('div', { class: 'claude-list' });
  private readonly tasks = new TasksView({
    change: (change) =>
      this.attempt(async (bridge) => this.showTasks(await bridge.changeTasks(change))),
    openChat: (id) => void this.openChat(id),
    models: (agent) => this.modelsOf(agent),
    hasProgram: (agent) => this.hasProgram(agent),
  });
  private readonly history = new HistoryView({
    isBusy: () => this.isGoingBack || this.isAnyWorking || this.tasks.isWorking,
    agentOf: (chat) => this.chats.get(chat)?.options.agent,
    goBack: (point) => void this.goBack(point),
    setLimit: (limit) => void this.changeHistory((bridge) => bridge.setHistoryLimit(limit)),
    clear: () => void this.changeHistory((bridge) => bridge.clearHistory()),
  });
  private readonly start = h('div', { class: 'claude-start' });
  private readonly messages = h('div', { class: 'claude-messages' });
  private readonly status = h('p', { class: 'claude-status dim', attrs: { role: 'status' } });
  private readonly log = h('div', { class: 'claude-log' }, this.start, this.messages, this.status);
  private readonly asked = h('div', { class: 'claude-requests' });
  private readonly alert = h('p', { class: 'claude-alert missing', attrs: { role: 'alert' } });
  private readonly queue = h('ol', {
    class: 'claude-queue',
    attrs: { 'aria-label': 'Queued messages', 'aria-live': 'polite' },
  });

  private readonly contextLabel = h('span', {
    class: 'claude-context',
    title: 'The AI is told which scene is open and what is selected in it',
  });
  private readonly input = h('textarea', { attrs: { rows: '2' } });
  private readonly agent = h('select', { attrs: { 'aria-label': 'AI' } });
  private readonly agentIcon = h('span', { class: 'claude-agent-slot' });
  private readonly model = h('select', { title: 'Model', attrs: { 'aria-label': 'Model' } });
  private readonly effort = h('select', {
    title: 'How long the AI thinks about it',
    attrs: { 'aria-label': 'Effort' },
  });
  private readonly edits = h('select', {
    title: 'What the AI has to ask you for in this chat, and in new ones',
    attrs: { 'aria-label': 'Permissions' },
  });
  private readonly sendLabel = h('span');
  private readonly sendButton = h(
    'button',
    { class: 'primary claude-send', attrs: { type: 'submit' } },
    icon('send'),
    this.sendLabel,
  );
  private readonly stopButton = button('Stop', () => void this.stop());
  /** In the place of Send while the chat is paused. */
  private readonly pauseText = h('p', { class: 'claude-pause', attrs: { role: 'status' } });
  private readonly timerTime = h('span');
  private readonly timer = h(
    'span',
    { class: 'claude-timer', attrs: { role: 'timer' } },
    icon('history'),
    this.timerTime,
  );
  private readonly cancelButton = button('Cancel', () => void this.answerPause('cancel'));
  private readonly anywayButton = button('Send Anyway', () => void this.answerPause('now'));
  private readonly waitButton = button('Continue as Soon as Possible', () => {
    void this.answerPause('wait');
  });
  private ticking: ReturnType<typeof setInterval> | undefined;
  private readonly composer = h(
    'form',
    { class: 'claude-composer' },
    h('div', { class: 'claude-context-line dim' }, icon('target'), this.contextLabel),
    this.input,
    this.pauseText,
    h(
      'div',
      { class: 'claude-options' },
      h('span', { class: 'claude-choice' }, this.agentIcon, this.agent),
      choice('sparkle', this.model),
      choice('gauge', this.effort),
      choice('shield', this.edits),
      h(
        'div',
        { class: 'claude-actions' },
        this.stopButton,
        this.timer,
        this.cancelButton,
        this.anywayButton,
        this.waitButton,
        this.sendButton,
      ),
    ),
  );

  constructor(
    private readonly bridge: ClaudeBridge | undefined,
    private readonly context: ClaudeContext,
  ) {
    this.stopButton.title = 'Stop (Esc)';
    this.stopButton.prepend(icon('stop'));
    this.cancelButton.title = 'Do not wait. What was not sent goes back into the message box.';
    this.waitButton.title = 'Go on by itself when the usage resets. Easel has to stay open.';
    this.waitButton.classList.add('primary');
    this.backButton.classList.add('claude-back');
    this.backButton.append(icon('back'), this.backName);
    this.listButton.prepend(icon('chat'));
    this.listButton.title = 'Chats of this project';
    this.newButton.title = 'Start a new chat';
    this.tasksButton.prepend(icon('checklist'));
    this.tasksButton.title = 'Write down what to make, and have it planned and done';
    this.historyButton.prepend(icon('history'));
    this.historyButton.title = 'Go back to the project from before or after a message';
    this.newButton.prepend(icon('plus'));
    this.edits.add(new Option('Ask before edits', 'ask'));
    this.edits.add(new Option('Edit without asking', 'accept'));
    this.edits.add(new Option('Allow everything', 'all'));
    this.listenToControls();
    this.element.append(
      h(
        'div',
        { class: 'claude-header' },
        this.headerIcon,
        this.title,
        this.backButton,
        this.listButton,
        this.tasksButton,
        this.historyButton,
        this.newButton,
      ),
      this.notice,
      this.list,
      this.tasks.element,
      this.history.element,
      this.log,
      this.asked,
      this.alert,
      this.queue,
      this.composer,
    );
    bridge?.onUpdate((update) => this.receive(update));
    bridge?.onTasks((list) => this.showTasks(list));
    this.render();
  }

  private listenToControls(): void {
    this.composer.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.send();
    });
    this.input.addEventListener('keydown', (e) => {
      // Enter also chooses a word in the keyboards of some languages.
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      void this.send();
    });
    this.input.addEventListener('input', () => {
      this.context.saveDraft(this.input.value);
      this.updateComposer();
    });
    this.element.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      const isBack = this.view !== 'chat';
      if (!isBack && !this.isWorking) return;
      e.preventDefault();
      e.stopPropagation();
      // Holding the key to go back must not also stop the AI.
      if (e.repeat) return;
      if (isBack) this.goToChat();
      else void this.stop();
    });
    this.log.addEventListener('scroll', () => {
      const { scrollHeight, scrollTop, clientHeight } = this.log;
      this.isAtEnd = scrollHeight - scrollTop - clientHeight < END_MARGIN;
    });
    // It gets lower when a request appears below it, or a longer message is written.
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.keepAtEnd()).observe(this.log);
    }
    this.agent.addEventListener('change', () => this.changeAgent(chosenAgent(this.agent)));
    this.model.addEventListener('change', () => {
      void this.changeOptions({ model: this.model.value || null });
    });
    this.effort.addEventListener('change', () => {
      void this.changeOptions({ effort: (this.effort.value || null) as ClaudeEffort | null });
    });
    this.edits.addEventListener('change', () => {
      void this.changeOptions({ edits: this.edits.value as ChatPermission });
    });
  }

  /**
   * Looks for the programs and the chats, the first time that the panel can be seen, and then for
   * programs that were not there.
   */
  refresh(): Promise<void> {
    const areAllThere = AGENTS.every((agent) => this.hasProgram(agent));
    if (!this.bridge || areAllThere || !this.context.isShown()) return Promise.resolve();
    return this.read(this.bridge);
  }

  /** Call when the project is opened, with what was saved for it. */
  setNewChat(options: NewChatOptions): void {
    this.lastChosen = options;
    this.render();
    void this.readModels(this.options.agent);
  }

  /** Call when the project is opened, with the message that was not sent the last time. */
  setDraft(text: string): void {
    if (this.input.value !== '') return; // the user has begun with another one
    this.input.value = text;
    this.updateComposer();
  }

  /** Moves the keyboard to the message. */
  focus(): void {
    if (this.view === 'tasks') this.tasks.focus();
    else if (this.composer.hidden) this.element.focus();
    else this.input.focus();
  }

  /** Call when another scene was opened or something else was selected. */
  updateContext(): void {
    this.contextLabel.textContent = this.context.label();
  }

  private read(bridge: ClaudeBridge): Promise<void> {
    this.reading ??= (async () => {
      try {
        const state = await bridge.read();
        const isSame = AGENTS.every(
          (agent) => this.state?.agents[agent].program === state.agents[agent].program,
        );
        if (isSame) return; // everything else arrives as an update
        this.state = state;
        this.tasks.show(state.tasks);
        this.chats.clear();
        for (const chat of state.chats) this.chats.set(chat.id, chat);
        // It looks through the project, which the rest does not have to wait for.
        void this.changeHistory((bridge) => bridge.history());
        void this.readModels(this.options.agent);
      } catch (error) {
        this.fail(error);
      }
      this.render();
    })().finally(() => (this.reading = null));
    return this.reading;
  }

  /** Has a program say which models there are, if none are known before its first answer. */
  private async readModels(agent: AgentId): Promise<void> {
    if (!this.hasProgram(agent) || this.modelsOf(agent).length > 1) return;
    if (this.askedForModels.has(agent)) return;
    this.askedForModels.add(agent);
    await this.attempt(async (bridge) => {
      this.showModels({ [agent]: await bridge.readModels(agent) });
    });
  }

  /** The groups of the task list have a list of models each. */
  private readTaskModels({ groups }: TaskList): void {
    for (const agent of new Set(groups.map((group) => group.agent))) void this.readModels(agent);
  }

  private showModels(models: Partial<Record<AgentId, ClaudeModel[]>>): void {
    for (const agent of AGENTS) {
      const found = models[agent];
      if (found && this.state) this.state.agents[agent].models = found;
    }
    this.renderOptions();
    this.tasks.render();
  }

  private hasProgram(agent: AgentId): boolean {
    return Boolean(this.state?.agents[agent].program);
  }

  private modelsOf(agent: AgentId): readonly ClaudeModel[] {
    return this.state?.agents[agent].models ?? [];
  }

  /** Who the open chat is with. */
  private get name(): string {
    return AGENT_NAMES[this.options.agent];
  }

  private get options(): ChatOptions {
    return this.chat?.options ?? this.newOptions;
  }

  /** The initial choice when drafting a commit message. */
  get selectedAgent(): AgentId {
    return this.options.agent;
  }

  /** What a new chat begins with. */
  private get newOptions(): ChatOptions {
    const { agent: chosen, edits } = this.lastChosen;
    // Whoever has only one of the programs does not have to choose it.
    const agent = this.hasProgram(chosen)
      ? chosen
      : (AGENTS.find((id) => this.hasProgram(id)) ?? chosen);
    return { agent, ...this.lastChosen[agent], edits };
  }

  private get isWorking(): boolean {
    return this.chat !== null && this.chat.state !== 'idle';
  }

  private get isAnyWorking(): boolean {
    return [...this.chats.values()].some(({ state }) => state !== 'idle');
  }

  private get messageContext(): MessageContext {
    const folder = this.state?.folder ?? '';
    return {
      folder,
      openFile: (path) => void this.context.openInCodeEditor(shortPath(path, folder)),
      toggled: this.toggled,
    };
  }

  private fail(error: unknown): void {
    this.alert.textContent = reasonOf(error);
  }

  // --- Doing things ------------------------------------------------------------------------------

  private async send(): Promise<void> {
    const { bridge, chat, options } = this;
    const text = this.input.value.trim();
    if (!bridge || text === '' || this.isSending) return;
    this.isSending = true;
    this.isAtEnd = true;
    this.input.value = '';
    this.alert.textContent = '';
    this.updateComposer();
    try {
      const context = await this.context.describe();
      const sent = await bridge.send(chat?.id ?? null, { text, ...context }, options);
      this.chats.set(sent.id, summaryOf(sent));
      // What is new in a chat that was open already has arrived as an update.
      if (this.chat === chat && !chat) this.show(sent);
    } catch (error) {
      this.fail(error);
      // Unless the user began with another one.
      if (this.input.value === '') this.input.value = text;
    } finally {
      this.isSending = false;
      // Only now, so that it is still there if Easel closes before it was sent.
      this.context.saveDraft(this.input.value);
      this.updateComposer();
    }
  }

  private async answerPause(answer: PauseAnswer): Promise<void> {
    const { chat } = this;
    if (!chat) return;
    const unsent = answer === 'cancel' ? chat.queue.map(({ text }) => text) : [];
    if (!(await this.attempt((bridge) => bridge.answerPause(chat.id, answer)))) return;
    if (unsent.length > 0) {
      this.input.value = [...unsent, this.input.value].filter(Boolean).join('\n\n');
      this.context.saveDraft(this.input.value);
    }
    if (answer === 'cancel' && chat.items.length === 0) {
      this.chats.delete(chat.id); // nothing was ever said in it
      if (this.chat === chat) this.show(null);
    }
    this.updateComposer();
    this.focus();
  }

  private async stop(): Promise<void> {
    const { chat } = this;
    if (!chat || !this.isWorking) return;
    await this.attempt((bridge) => bridge.stop(chat.id));
  }

  private async answer(request: string, answer: PermissionAnswer): Promise<void> {
    const { chat } = this;
    if (!chat) return;
    const card = this.requests.get(request);
    const hadFocus = card?.contains(document.activeElement);
    if (card) card.inert = true;
    const isDone = await this.attempt((bridge) => bridge.answer(chat.id, request, answer));
    if (card && !isDone) card.inert = false;
    if (hadFocus && isDone) this.focus();
  }

  /** Only for a new chat: no other program has what was said in one. */
  private changeAgent(agent: AgentId): void {
    this.remember({ agent });
    this.render();
    this.askedForModels.delete(agent); // again if it failed, such as when nobody was signed in
    void this.readModels(agent);
  }

  private async changeOptions(change: Partial<Omit<ChatOptions, 'agent'>>): Promise<void> {
    const options = { ...this.options, ...change };
    const { efforts } = this.findModel(options.model) ?? {};
    if (options.effort && efforts && !efforts.includes(options.effort)) options.effort = null;
    const { agent, model, effort } = options;
    this.remember({
      agent,
      [agent]: { model, effort },
      // Not those of an open chat, which can come from Allow All in This Chat.
      ...(change.edits ? { edits: change.edits } : {}),
    });
    const { chat } = this;
    if (chat) {
      chat.options = options;
      await this.attempt((bridge) => bridge.configure(chat.id, options));
    }
    this.renderOptions();
  }

  private remember(change: Partial<NewChatOptions>): void {
    this.lastChosen = { ...this.lastChosen, ...change };
    this.context.saveNewChat(this.lastChosen);
  }

  private async openChat(id: string): Promise<void> {
    await this.attempt(async (bridge) => {
      const chat = await bridge.open(id);
      this.view = 'chat';
      this.show(chat);
      this.focus();
      void this.readModels(chat.options.agent);
    });
  }

  private async goBack(point: HistoryPoint): Promise<void> {
    if (this.isGoingBack) return;
    this.isGoingBack = true;
    this.renderHistory();
    const isDone = await this.attempt(async (bridge) => {
      this.history.show(await this.context.replaceFiles(() => bridge.goBack(point)));
    });
    this.isGoingBack = false;
    // Some of it can be done, or the version of now was added.
    if (!isDone) await this.readHistory();
    this.renderHistory();
  }

  private async changeHistory(
    change: (bridge: ClaudeBridge) => Promise<ProjectHistory>,
  ): Promise<void> {
    const isDone = await this.attempt(async (bridge) => this.history.show(await change(bridge)));
    if (isDone) this.renderHistory();
  }

  /** Without a word if it fails: there is something more important to tell. */
  private async readHistory(): Promise<void> {
    try {
      if (this.bridge) this.history.show(await this.bridge.history());
    } catch (error) {
      console.error('The history could not be read', error);
    }
  }

  private newChat(): void {
    this.view = 'chat';
    this.show(null);
    this.focus();
  }

  private async remove(id: string): Promise<void> {
    const isDone = await this.attempt((bridge) => bridge.remove(id));
    if (!isDone) return;
    this.deleting = null;
    this.chats.delete(id);
    if (this.chat?.id === id) this.show(null);
    else this.render();
    this.listButton.focus();
  }

  /** Tells the user if it does not work out. */
  private async attempt(action: (bridge: ClaudeBridge) => Promise<void>): Promise<boolean> {
    if (!this.bridge) return false;
    this.alert.textContent = '';
    try {
      await action(this.bridge);
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  private receive({ chat, items, requests, queue, models, history }: ChatUpdate): void {
    // Text arrives many times a second. A list that is made anew each time cannot be clicked.
    const isListed = JSON.stringify(this.chats.get(chat.id)) === JSON.stringify(chat);
    const wasWorking = this.isAnyWorking;
    const wasPaused = Boolean(this.chats.get(chat.id)?.pause);
    this.chats.set(chat.id, chat);
    if (chat.pause && !wasPaused && chat.pause.resumesAt === null && !this.context.isShown()) {
      const name = AGENT_NAMES[chat.options.agent];
      this.context.notify(`${describePause(chat.pause, name)} Choose in the AI Code panel.`);
    }
    if (history) this.history.show(history);
    if (history || wasWorking !== this.isAnyWorking) this.renderHistory();
    if (models) this.showModels(models);
    if (requests.length > 0 && !this.context.isShown()) {
      const isNew = requests.some(({ id }) => !this.announced.has(id));
      for (const { id } of requests) this.announced.add(id);
      const name = AGENT_NAMES[chat.options.agent];
      if (isNew) this.context.notify(`${name} waits for your answer in the AI Code panel.`);
    }
    if (this.view === 'chats' && !isListed) this.renderList();
    const open = this.chat;
    if (open?.id !== chat.id) {
      if (!open && !isListed) this.render();
      return;
    }
    const { edits } = open.options;
    Object.assign(open, chat, { requests });
    if (queue) {
      open.queue = queue;
      this.renderQueue();
    }
    // The user can also allow everything where the chat asks for something.
    if (edits !== chat.options.edits) this.renderOptions();
    for (const item of items) {
      const index = open.items.findLastIndex(({ id }) => id === item.id);
      if (index < 0) open.items.push(item);
      else open.items[index] = item;
      this.showItem(item);
    }
    this.renderChat();
  }

  private showTasks(list: TaskList): void {
    const wasWorking = this.tasks.isWorking;
    const wasStarted = this.areTasksStarted;
    this.areTasksStarted = list.isStarted;
    this.tasks.show(list);
    if (this.view === 'tasks') this.readTaskModels(list);
    if (wasWorking !== this.tasks.isWorking) this.renderHistory();
    if (!wasStarted || list.isStarted || this.context.isShown()) return;
    const isDone = list.tasks.every(({ state }) => state === 'done');
    this.context.notify(isDone ? 'The task list is done.' : 'Work on the task list has stopped.');
  }

  // --- Showing it --------------------------------------------------------------------------------

  /** Opens a chat, or a new one. */
  private show(chat: Chat | null): void {
    this.chat = chat;
    this.items.clear();
    this.toggled.clear();
    this.history.forgetMarks();
    this.requests.clear();
    this.asked.replaceChildren();
    this.messages.replaceChildren();
    this.renderQueue();
    for (const item of chat?.items ?? []) this.showItem(item);
    this.isAtEnd = true;
    this.render();
  }

  private showItem(item: ChatItem): void {
    const shown = renderItem(item, this.messageContext);
    const element =
      item.kind === 'user'
        ? h('div', { class: 'claude-said' }, shown, this.history.mark(item.id))
        : shown;
    const old = this.items.get(item.id);
    this.items.set(item.id, element);
    if (!old) return this.messages.append(element);
    const hadFocus = old.contains(document.activeElement);
    old.replaceWith(element);
    if (hadFocus) element.querySelector('summary')?.focus();
  }

  private showView(view: typeof this.view): void {
    this.view = view;
    this.deleting = null;
    this.render();
    // The user may have changed something since the last message.
    if (view === 'history') void this.changeHistory((bridge) => bridge.history());
    if (view === 'tasks') {
      this.tasks.focus();
      this.readTaskModels(this.tasks.shown);
    }
  }

  /** Back to the chat that was open, which stays open behind the other views. */
  private goToChat(): void {
    this.showView('chat');
    this.focus();
  }

  private renderHistory(): void {
    this.history.render();
    this.keepAtEnd();
  }

  private render(): void {
    const { bridge, state, view } = this;
    const isListOpen = view === 'chats';
    const isMissing = !this.hasProgram(this.options.agent);
    const areAllMissing = !AGENTS.some((agent) => this.hasProgram(agent));
    this.listButton.setAttribute('aria-pressed', String(isListOpen));
    this.listButton.disabled = this.chats.size === 0 && !isListOpen;
    this.tasksButton.setAttribute('aria-pressed', String(view === 'tasks'));
    this.tasksButton.disabled = areAllMissing && view !== 'tasks';
    this.historyButton.setAttribute('aria-pressed', String(view === 'history'));
    this.historyButton.disabled = !state;
    this.newButton.disabled = areAllMissing;
    this.notice.hidden = !isMissing || view !== 'chat';
    this.list.hidden = !isListOpen;
    this.tasks.element.hidden = view !== 'tasks';
    this.history.element.hidden = view !== 'history';
    this.log.hidden = view !== 'chat' || (isMissing && !this.chat);
    this.composer.hidden = isMissing || view !== 'chat';
    if (!bridge) this.notice.replaceChildren('AI Code needs the desktop app.');
    else if (!state) this.notice.replaceChildren('Looking for Claude Code and Codex…');
    else if (isMissing) {
      const wanted = areAllMissing ? AGENTS : [this.options.agent];
      this.notice.replaceChildren(...this.missingNotice(bridge, wanted));
    }
    if (isListOpen) this.renderList();
    this.renderOptions();
    this.updateContext();
    this.renderStart();
    this.renderChat();
    this.renderHistory();
  }

  /** @param wanted Any one of these is enough. */
  private missingNotice(bridge: ClaudeBridge, wanted: readonly AgentId[]): Node[] {
    const programs = wanted.map((agent) => PROGRAM_NAMES[agent]);
    const text =
      programs.length === 1
        ? `${programs[0]} was not found on this computer. This chat runs that program, with your own login and ${AGENT_NAMES[wanted[0]!]} plan.`
        : `Neither ${programs.join(' nor ')} was found on this computer. This panel runs one of them, with your own login and Claude or ChatGPT plan.`;
    return [
      icon('warning'),
      h('p', { text }),
      ...wanted.map((agent) => {
        const { page, signIn } = INSTALLATIONS[agent];
        const attrs = { href: page, target: '_blank', rel: 'noreferrer' };
        return h(
          'p',
          {},
          agentMark(agent),
          ' ',
          h('a', { text: `Install ${PROGRAM_NAMES[agent]}`, attrs }),
          ` for ${AGENT_NAMES[agent]}, run “${signIn}” once in a terminal to sign in, and come back here.`,
        );
      }),
      button('Look Again', () => void this.read(bridge)),
    ];
  }

  /** What changes while Claude works. */
  private renderChat(): void {
    const { chat, view } = this;
    const name = chat?.title || 'New chat';
    this.title.textContent = name;
    this.title.title = name;
    this.title.hidden = view !== 'chat';
    this.backName.textContent = name;
    this.backButton.title = `Back to “${name}” (Esc)`;
    this.backButton.setAttribute('aria-label', `Back to “${name}”`);
    this.backButton.hidden = view === 'chat';
    showIn(this.headerIcon, agentMark(this.options.agent));
    this.headerIcon.hidden = view !== 'chat';
    this.start.hidden = chat !== null;
    this.renderRequests();
    this.asked.hidden = view !== 'chat' || this.requests.size === 0;
    this.queue.hidden = view !== 'chat' || !chat?.queue.length;
    const text = chat && chat.state !== 'idle' ? `${this.name} ${STATE_TEXTS[chat.state]}` : '';
    // Only when it changes, so that it is not announced again.
    if (this.status.textContent !== text) {
      this.status.replaceChildren(...(chat && text ? [stateIcon(chat.state), text] : []));
    }
    this.updateComposer();
    this.keepAtEnd();
  }

  private renderRequests(): void {
    const requests = this.chat?.requests ?? [];
    for (const [id, card] of this.requests) {
      if (requests.some((request) => request.id === id)) continue;
      card.remove();
      this.requests.delete(id);
    }
    // The others stay as they are, with what the user wrote in them.
    for (const request of requests) {
      if (this.requests.has(request.id)) continue;
      const card = renderRequest(
        request,
        this.name,
        this.messageContext,
        (answer) => void this.answer(request.id, answer),
      );
      this.requests.set(request.id, card);
      this.asked.append(card);
    }
  }

  private renderQueue(): void {
    const { chat } = this;
    // Keep Esc and typing in the panel when the focused trash button disappears.
    if (this.queue.contains(document.activeElement)) this.focus();
    this.queue.replaceChildren();
    if (!chat) return;
    for (const { id, text } of chat.queue) {
      const remove = button('', () => {
        void this.attempt((bridge) => bridge.deleteQueued(chat.id, id));
      });
      remove.className = 'icon-button';
      remove.title = 'Delete queued message';
      remove.setAttribute('aria-label', `Delete queued message: ${text}`);
      remove.append(icon('trash'));
      this.queue.append(
        h(
          'li',
          {},
          h('span', { class: 'dim', text: 'Queued' }),
          h('span', { class: 'claude-queued-text', text, title: text }),
          remove,
        ),
      );
    }
  }

  private keepAtEnd(): void {
    if (this.isAtEnd) this.log.scrollTop = this.log.scrollHeight;
  }

  private updateComposer(): void {
    const { isWorking } = this;
    this.renderPause();
    const label = isWorking ? 'Queue' : 'Send';
    if (this.sendLabel.textContent !== label) {
      this.sendLabel.textContent = label;
      this.sendButton.title = `${label} (Enter)`;
    }
    this.stopButton.hidden = !isWorking;
    this.sendButton.disabled = this.isSending || this.input.value.trim() === '';
  }

  /** What the user can do in the place of Send while there is little or no usage left. */
  private renderPause(): void {
    const pause = this.chat?.pause ?? null;
    const isWaiting = pause !== null && pause.resumesAt !== null;
    const text = pause ? describePause(pause, this.name) : '';
    // Only when it changes, so that it is not announced again.
    if (this.pauseText.textContent !== text) this.pauseText.textContent = text;
    this.pauseText.hidden = !pause;
    this.sendButton.hidden = pause !== null;
    this.cancelButton.hidden = !pause;
    this.waitButton.hidden = !pause || isWaiting;
    this.anywayButton.hidden = !pause || isWaiting || pause.left <= 0;
    this.timer.hidden = !isWaiting;
    clearInterval(this.ticking);
    const resumesAt = pause?.resumesAt ?? null;
    if (resumesAt === null) return;
    const tick = (): void => {
      this.timerTime.textContent = `Continues in ${countdown(resumesAt - Date.now())}`;
    };
    tick();
    this.ticking = setInterval(tick, 1000);
  }

  /** A new chat says what it is for, and lists the latest ones. */
  private renderStart(): void {
    const recent = this.sortedChats().slice(0, RECENT_CHATS);
    const about = `${this.name} works on your project. What it changes is saved. Undo cannot take it back, but History can.`;
    this.start.replaceChildren(
      h('div', { class: 'claude-hero' }, agentMark(this.newOptions.agent)),
      h('p', { text: about }),
      h(
        'ul',
        { class: 'claude-abilities' },
        ...ABILITIES.map(([name, text]) => h('li', {}, icon(name), text)),
      ),
      ...(recent.length > 0
        ? [
            h('h3', { text: 'Recent chats' }),
            h('ul', {}, ...recent.map((chat) => h('li', {}, this.chatButton(chat)))),
          ]
        : []),
    );
  }

  private sortedChats(): ChatSummary[] {
    return [...this.chats.values()].sort((a, b) => b.updated - a.updated);
  }

  private renderList(): void {
    const { activeElement } = document;
    const focused = this.list.contains(activeElement)
      ? (activeElement as HTMLElement).dataset['key']
      : undefined;
    const rows = this.sortedChats().map((chat) => {
      if (this.deleting === chat.id) return h('li', {}, ...this.deleteQuestion(chat));
      const remove = button('', () => this.askToDelete(chat.id));
      remove.className = 'icon-button';
      remove.title = 'Delete this chat';
      remove.setAttribute('aria-label', `Delete ${chat.title}`);
      remove.dataset['key'] = `delete ${chat.id}`;
      remove.append(icon('trash'));
      return h('li', {}, this.chatButton(chat), remove);
    });
    this.list.replaceChildren(
      rows.length > 0
        ? h('ul', {}, ...rows)
        : h('p', { class: 'empty-state', text: 'There are no chats in this project yet.' }),
    );
    if (focused === undefined) return;
    const keyed = [...this.list.querySelectorAll<HTMLElement>('[data-key]')];
    keyed.find((element) => element.dataset['key'] === focused)?.focus();
  }

  private chatButton({ id, title, updated, state, options, pause }: ChatSummary): HTMLElement {
    const row = button('', () => void this.openChat(id));
    row.className = 'claude-chat';
    row.dataset['key'] = id;
    row.setAttribute('aria-current', String(id === this.chat?.id));
    const when = { idle: timeAgo(updated), running: 'working…', waiting: 'waits for you' }[state];
    const about = pause ? 'waits for usage' : when;
    const mark = stateIcon(state);
    mark.classList.add('claude-chat-state', state);
    row.append(
      agentMark(options.agent),
      h('span', { class: 'claude-chat-title', text: title || 'Chat' }),
      ...(state === 'idle' ? [] : [mark]),
      h('span', { class: 'dim', text: about }),
    );
    return row;
  }

  private askToDelete(id: string | null): void {
    this.deleting = id;
    this.renderList();
    this.list.querySelector<HTMLElement>('.claude-delete button')?.focus();
  }

  private deleteQuestion({ id, title }: ChatSummary): Node[] {
    const remove = button('Delete', () => void this.remove(id));
    remove.prepend(icon('trash'));
    return [
      h(
        'div',
        { class: 'claude-delete' },
        h('p', { text: `Delete “${title}”?` }),
        remove,
        button('Cancel', () => this.askToDelete(null)),
      ),
    ];
  }

  private findModel(value: string | null): ClaudeModel | undefined {
    return this.modelsOf(this.options.agent).find((model) => model.value === value);
  }

  private renderAgent(): void {
    const { agent } = this.options;
    this.agent.replaceChildren(...agentOptions((id) => this.hasProgram(id)));
    this.agent.value = agent;
    this.agent.disabled = this.chat !== null;
    this.agent.title = this.chat
      ? `This chat is with ${this.name}. Start a new one to choose.`
      : 'Who the chat is with';
    showIn(this.agentIcon, agentMark(agent));
    this.input.placeholder = `What should ${this.name} do?`;
    this.input.setAttribute('aria-label', `Message to ${this.name}`);
  }

  private renderOptions(): void {
    this.renderAgent();
    const { agent, model, effort, edits } = this.options;
    const models = this.modelsOf(agent);
    this.model.replaceChildren(
      ...models.map(({ value, name, description = '' }) => {
        const option = new Option(name, value ?? '');
        option.title = description;
        return option;
      }),
    );
    // Such as one that was chosen with another version of the program.
    if (!models.some(({ value }) => value === model)) {
      this.model.add(new Option(model ?? 'Default model', model ?? ''));
    }
    this.model.value = model ?? '';

    const efforts = this.findModel(model)?.efforts ?? AGENT_EFFORTS[agent];
    this.effort.replaceChildren(
      new Option('Default effort', ''),
      ...efforts.map((value) => new Option(EFFORT_NAMES[value], value)),
    );
    if (effort && !efforts.includes(effort)) {
      this.effort.add(new Option(EFFORT_NAMES[effort], effort));
    }
    this.effort.value = effort ?? '';
    this.effort.disabled = efforts.length === 0 && !effort;
    this.edits.value = edits;
  }
}

/** For what a chat is doing. */
function stateIcon(state: ChatState): SVGSVGElement {
  const names = { idle: 'chat', running: 'spinner', waiting: 'question' } as const;
  const mark = icon(names[state]);
  if (state === 'running') mark.classList.add('claude-spin');
  return mark;
}

/** A list to choose from, with an icon that says what it is for. */
function choice(name: IconName, select: HTMLSelectElement): HTMLElement {
  return h('span', { class: 'claude-choice' }, icon(name), select);
}

/** Puts an icon in its place, unless it is there already, so that it is not read out again. */
function showIn(slot: HTMLElement, mark: Element): void {
  if (slot.firstElementChild?.outerHTML !== mark.outerHTML) slot.replaceChildren(mark);
}

function summaryOf({ id, title, updated, options, state, pause }: Chat): ChatSummary {
  return { id, title, updated, options, state, pause };
}
