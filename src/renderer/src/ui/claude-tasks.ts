/** The task list of the AI Code panel: what the user wants to have made, in groups. */

import {
  AGENT_EFFORTS,
  AGENT_NAMES,
  EFFORT_NAMES,
  type AgentId,
  type ChatPermission,
  type ClaudeEffort,
  type ClaudeModel,
} from '../../../shared/claude';
import {
  EMPTY_TASK_LIST,
  isTaskPlanned,
  MAX_TASK_LENGTH,
  splitTasks,
  type ClaudeTask,
  type TaskChange,
  type TaskGroup,
  type TaskList,
  type TaskState,
} from '../../../shared/claude-tasks';
import { agentMark, agentOptions, chosenAgent } from './agent-mark';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { button } from './settings-dialog';

export interface TaskActions {
  /** Resolves to false, and tells the user why, if it did not work out. */
  change(change: TaskChange): Promise<boolean>;
  openChat(id: string): void;
  models(agent: AgentId): readonly ClaudeModel[];
  hasProgram(agent: AgentId): boolean;
}

const STATE_NAMES: Record<TaskState, string> = {
  waiting: 'To do',
  running: 'Working',
  done: 'Done',
  failed: 'Not done',
};
const STATE_ICONS: Record<TaskState, IconName> = {
  waiting: 'circle',
  running: 'spinner',
  done: 'check',
  failed: 'close',
};

/** Shows the list, and passes on what the user does with it. */
export class TasksView {
  readonly element = h('div', { class: 'claude-tasks' });

  private list: TaskList = EMPTY_TASK_LIST;
  private isAdding = false;
  /** The tasks whose results are shown. */
  private readonly opened = new Set<string>();

  private readonly input = h('textarea', {
    attrs: {
      rows: '2',
      maxlength: String(MAX_TASK_LENGTH),
      placeholder: 'What should be made? Paste a list to add several.',
      'aria-label': 'New task',
    },
  });
  private readonly addButton = h('button', {
    text: 'Add',
    title: 'Add (Enter)',
    attrs: { type: 'submit' },
  });
  private readonly agent = h('select', {
    title: 'Who sorts the tasks, and does the groups that are planned from now on',
    attrs: { 'aria-label': 'AI for tasks' },
  });
  private readonly edits = h('select', {
    title: 'What the AI has to ask you for, in the chats of all tasks',
    attrs: { 'aria-label': 'Permissions of tasks' },
  });
  private readonly planButton = button('Plan', () => void this.actions.change({ kind: 'plan' }));
  private readonly startButton = button('Start', () => void this.actions.change({ kind: 'start' }));
  private readonly stopButton = button('Stop', () => void this.actions.change({ kind: 'stop' }));
  private readonly status = h('p', { class: 'claude-status', attrs: { role: 'status' } });
  private readonly groups = h('div', { class: 'claude-groups' });
  private readonly clearButton = button('Clear Done', () => {
    void this.actions.change({ kind: 'clear-done' });
  });

  constructor(private readonly actions: TaskActions) {
    this.addButton.prepend(icon('plus'));
    this.planButton.prepend(icon('checklist'));
    this.planButton.title =
      'Have the tasks sorted into groups, find out what comes first, and choose the models';
    this.startButton.prepend(icon('play'));
    this.startButton.classList.add('primary');
    this.stopButton.prepend(icon('stop'));
    this.clearButton.prepend(icon('trash'));
    this.clearButton.title = 'Take what is done off the list. The chats stay.';
    this.edits.add(new Option('Ask before edits', 'ask'));
    this.edits.add(new Option('Edit without asking', 'accept'));
    this.edits.add(new Option('Allow everything', 'all'));
    this.agent.addEventListener('change', () => {
      void this.actions.change({ kind: 'agent', agent: chosenAgent(this.agent) });
    });
    this.edits.addEventListener('change', () => {
      const edits = this.edits.value as ChatPermission;
      void this.actions.change({ kind: 'edits', edits });
    });
    const form = h('form', { class: 'claude-new-task' }, this.input, this.addButton);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.add();
    });
    this.input.addEventListener('keydown', (e) => {
      // Enter also chooses a word in the keyboards of some languages.
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      void this.add();
    });
    this.element.append(
      h('p', {
        class: 'dim',
        text: 'The AI does these one after the other. It groups what belongs together, so that it reads things only once, and picks the smallest model that will do.',
      }),
      form,
      h(
        'div',
        { class: 'claude-task-options' },
        h('span', { class: 'claude-choice' }, icon('bot'), this.agent),
        h('span', { class: 'claude-choice' }, icon('shield'), this.edits),
        this.planButton,
        this.startButton,
        this.stopButton,
      ),
      this.status,
      this.groups,
      this.clearButton,
    );
    this.render();
  }

  /** Whether files of the project are being changed, or will be in a moment. */
  get isWorking(): boolean {
    return this.list.isStarted && this.list.state !== 'limited';
  }

  get shown(): TaskList {
    return this.list;
  }

  show(list: TaskList): void {
    this.list = list;
    this.render();
  }

  /** Moves the keyboard to the new task. */
  focus(): void {
    this.input.focus();
  }

  private async add(): Promise<void> {
    const { value } = this.input;
    const texts = splitTasks(value);
    if (texts.length === 0 || this.isAdding) return;
    this.isAdding = true;
    this.input.value = '';
    const isDone = await this.actions.change({ kind: 'add', texts });
    // Unless the user began with another one.
    if (!isDone && this.input.value === '') this.input.value = value;
    this.isAdding = false;
  }

  render(): void {
    const { tasks, groups, state, agent, edits } = this.list;
    const focused = document.activeElement?.getAttribute('data-task-control');
    const isIdle = state === 'idle';
    const hasFresh = tasks.some((task) => task.state === 'waiting' && !task.isBegun);
    const isLeft = tasks.some((task) => task.state !== 'done');
    this.agent.replaceChildren(...agentOptions((id) => this.actions.hasProgram(id)));
    this.agent.value = agent;
    this.edits.value = edits;
    this.planButton.disabled = !isIdle || !hasFresh;
    // The plan can be made without starting, and be started while it is made.
    this.startButton.hidden = !isIdle && (state !== 'planning' || this.list.isStarted);
    this.startButton.disabled = !isLeft;
    this.stopButton.hidden = isIdle;
    this.clearButton.hidden = !tasks.some((task) => task.state === 'done');
    this.renderStatus();

    const unplanned = tasks.filter(({ id }) => !isTaskPlanned(this.list, id));
    this.groups.replaceChildren(
      ...groups.map((group, i) => this.renderGroup(group, i)),
      ...(unplanned.length > 0
        ? [
            h(
              'section',
              { class: 'claude-group' },
              h('h3', { text: 'Not planned yet' }),
              h('ul', {}, ...unplanned.map((task) => this.renderTask(task))),
            ),
          ]
        : []),
    );
    if (!focused || document.activeElement?.getAttribute('data-task-control') === focused) return;
    const controls = [...this.groups.querySelectorAll<HTMLElement>('[data-task-control]')];
    controls.find((control) => control.dataset['taskControl'] === focused)?.focus();
  }

  private renderStatus(): void {
    const { tasks, state, worker, resumesAt, problem } = this.list;
    const name = AGENT_NAMES[worker];
    const done = tasks.filter((task) => task.state === 'done').length;
    const texts = {
      idle: problem ?? (tasks.length === 0 ? '' : `${done} of ${tasks.length} done`),
      planning: `${name} is planning…`,
      running: `${name} is working. ${done} of ${tasks.length} done`,
      limited: `Your ${name} plan has nothing left for now. Goes on by itself ${timeOf(resumesAt)}.`,
    };
    const text = texts[state];
    // Only when it changes, so that it is not announced again.
    if (this.status.dataset['text'] === text) return;
    this.status.dataset['text'] = text;
    this.status.classList.toggle('missing', state === 'idle' && problem !== null);
    const isBusy = state === 'planning' || state === 'running';
    const mark = isBusy ? icon('spinner') : state === 'limited' ? icon('pause') : null;
    if (isBusy) mark?.classList.add('claude-spin');
    this.status.replaceChildren(...(mark ? [mark] : []), ...(text ? [text] : []));
  }

  private renderGroup(group: TaskGroup, index: number): HTMLElement {
    const { groups, tasks } = this.list;
    const own = group.tasks.flatMap((id) => tasks.find((task) => task.id === id) ?? []);
    const before = groups.filter(({ id }) => group.after.includes(id)).map(({ title }) => title);
    const { chat } = group;
    const hasBegun = own.some(({ isBegun }) => isBegun);
    const open = button('Open Chat', () => chat !== null && this.actions.openChat(chat));
    open.prepend(icon('chat'));
    open.dataset['taskControl'] = `chat ${group.id}`;
    return h(
      'section',
      { class: 'claude-group', dataset: { group: group.id } },
      h(
        'div',
        { class: 'claude-group-title' },
        agentMark(group.agent),
        h('h3', { text: `${index + 1}. ${group.title}` }),
        hasBegun && chat !== null && open,
      ),
      group.reason !== '' && h('p', { class: 'dim', text: group.reason }),
      before.length > 0 && h('p', { class: 'dim', text: `After: ${before.join(', ')}` }),
      own.some(({ state }) => state !== 'done') &&
        h('div', { class: 'claude-task-options' }, ...this.renderChoices(group)),
      h('ul', {}, ...own.map((task) => this.renderTask(task))),
    );
  }

  private renderChoices(group: TaskGroup): HTMLElement[] {
    const { agent, model, effort } = group;
    const models = this.actions.models(agent);
    const known = models.find(({ value }) => value === model);
    const names = models.map(({ value, name }) => ({ value: value ?? '', name }));
    if (!known) names.push({ value: model ?? '', name: model ?? 'Default model' });
    const efforts = (known?.efforts ?? AGENT_EFFORTS[agent]).map((value) => ({
      value,
      name: EFFORT_NAMES[value],
    }));

    const agentList = h('select', { title: 'AI' });
    agentList.append(...agentOptions((id) => this.actions.hasProgram(id)));
    agentList.value = agent;
    agentList.disabled = group.chat !== null; // nobody else has what was said in it
    const modelList = choiceOf('Model', names, model ?? '');
    const anyEffort = { value: '', name: 'Default effort' };
    const effortList = choiceOf('Effort', [anyEffort, ...efforts], effort ?? '');
    const save = (change: Pick<TaskGroup, 'agent' | 'model' | 'effort'>): void => {
      void this.actions.change({ kind: 'configure', group: group.id, ...change });
    };
    // Others have other models.
    agentList.addEventListener('change', () => {
      save({ agent: chosenAgent(agentList), model: null, effort: null });
    });
    const saveModel = (): void => {
      const chosen = modelList.value || null;
      const left = models.find(({ value }) => value === chosen)?.efforts;
      const wanted = (effortList.value || null) as ClaudeEffort | null;
      const fits = wanted === null || !left || left.includes(wanted);
      save({ agent, model: chosen, effort: fits ? wanted : null });
    };
    modelList.addEventListener('change', saveModel);
    effortList.addEventListener('change', saveModel);
    for (const list of [agentList, modelList, effortList]) {
      list.setAttribute('aria-label', `${list.title} for ${group.title}`);
      list.dataset['taskControl'] = `${list.title} ${group.id}`;
    }
    return [
      h('span', { class: 'claude-choice' }, icon('bot'), agentList),
      h('span', { class: 'claude-choice' }, icon('sparkle'), modelList),
      h('span', { class: 'claude-choice' }, icon('gauge'), effortList),
    ];
  }

  private renderTask(task: ClaudeTask): HTMLElement {
    const { id, text, state, result } = task;
    const mark = icon(STATE_ICONS[state]);
    if (state === 'running') mark.classList.add('claude-spin');
    const stateMark = h(
      'span',
      {
        class: `claude-tool-state ${state}`,
        title: STATE_NAMES[state],
        attrs: { role: 'img', 'aria-label': STATE_NAMES[state] },
      },
      mark,
    );
    const remove = button('', () => void this.actions.change({ kind: 'remove', task: id }));
    remove.className = 'icon-button';
    remove.title = 'Take this task off the list';
    remove.setAttribute('aria-label', `Remove ${text}`);
    remove.dataset['taskControl'] = `remove ${id}`;
    remove.append(icon('trash'));
    return h(
      'li',
      { class: state },
      stateMark,
      h(
        'div',
        { class: 'claude-task-text' },
        h('p', { text }),
        // Why it is not done is worth more than a click.
        state === 'failed' && result !== '' && h('p', { class: 'missing', text: result }),
        state === 'done' && result !== '' && this.renderResult(task),
      ),
      state !== 'running' && remove,
    );
  }

  private renderResult({ id, result }: ClaudeTask): HTMLElement {
    const caret = icon('caret');
    caret.classList.add('claude-caret');
    const head = h('summary', { dataset: { taskControl: `result ${id}` } }, caret, 'Result');
    const details = h('details', { class: 'dim' }, head, h('p', { text: result }));
    // It is made anew when something changes.
    details.open = this.opened.has(id);
    head.addEventListener('click', () => {
      if (details.open) this.opened.delete(id);
      else this.opened.add(id);
    });
    return details;
  }
}

function choiceOf(
  title: string,
  options: readonly { value: string; name: string }[],
  value: string,
): HTMLSelectElement {
  const list = h('select', { title });
  for (const option of options) list.add(new Option(option.name, option.value));
  list.value = value;
  return list;
}

/** When something goes on, with the day if that is not today. */
function timeOf(time: number | null): string {
  if (time === null) return 'later';
  const date = new Date(time);
  const isToday = date.toDateString() === new Date().toDateString();
  const day = isToday ? '' : `${date.toLocaleDateString()} `;
  return `at ${day}${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}
