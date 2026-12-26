import { isSameStack, linkStack, placesIn } from './stack.js';

/**
 * The console of a play window. Collapsed, it is a bar at the bottom that counts what the game
 * printed; expanded, it lists the messages, which can be filtered by kind and text, and by the
 * script that printed them, with the time of each if asked for. Each message shows the line it comes
 * from and the calls that led there, which open in the code editor. What packages print
 * shows beside them, unless it is hidden. The console hides while the developer tools are open, which
 * have a console of their own, see `game-window.ts`. The tilde key adds the frame rate next to the bar,
 * then hides both, then brings back the bar. A click on the frame rate shows what a frame costs.
 * Vite serves this file to the window, see `play-server.ts`.
 */

/** The kinds of message, in the order the console shows them. */
const KINDS = [
  { type: 'log', label: 'Logs', one: 'log', many: 'logs' },
  { type: 'info', label: 'Info', one: 'info message', many: 'info messages' },
  { type: 'warn', label: 'Warnings', one: 'warning', many: 'warnings' },
  { type: 'error', label: 'Errors', one: 'error', many: 'errors' },
];

/** Which kind each method of `console` prints. */
const METHODS = { log: 'log', debug: 'log', trace: 'log', dir: 'log', info: 'info', warn: 'warn' };

/** Older messages are dropped, so a game that prints every frame does not slow down. */
const MAX_ENTRIES = 1000;
const MAX_TEXT = 10_000;
/** How deep and how much of an object a message shows. */
const MAX_DEPTH = 2;
const MAX_ITEMS = 10;

const STORAGE_KEY = 'easel.console';
const ROOT_ID = 'easel-console';
const MIN_HEIGHT = 80;
const DEFAULT_HEIGHT = 240;
/** What the tilde key goes through: the console, then with the frame rate, then neither. */
const MODES = ['console', 'fps', 'hidden'];
/** How far back the frame rate looks, and how often it is shown, in milliseconds. */
const FPS_WINDOW = 5000;
const FPS_REFRESH = 500;
/**
 * What a click on the frame rate adds to it. The engine counts all of it in every frame anyway. Times
 * differ from frame to frame, so they are averages; the others are of the last frame.
 * @type {{
 *   label: string,
 *   title: string,
 *   read: (stats: import('playcanvas').AppStats) => number | undefined,
 *   format: (value: number) => string,
 *   isAverage?: boolean,
 * }[]}
 */
const FRAME_STATS = [
  {
    label: 'Draw calls',
    title: 'How many times the graphics card is told to draw something in a frame, with shadows',
    read: (stats) => stats.drawCallCount,
    format: formatNumber,
  },
  {
    label: 'Triangles',
    title: 'How many triangles are drawn in a frame, with shadows',
    read: (stats) => stats.primitiveCount,
    format: formatNumber,
  },
  {
    label: 'Update',
    title: 'Time of the processor for scripts, physics and animations in a frame',
    read: (stats) => stats.cpuUpdateTime,
    format: formatDuration,
    isAverage: true,
  },
  {
    label: 'Render',
    title: 'Time of the processor for preparing what is drawn in a frame',
    read: (stats) => stats.cpuRenderTime,
    format: formatDuration,
    isAverage: true,
  },
  {
    label: 'GPU memory',
    title: 'About how much memory textures and meshes take on the graphics card',
    read: (stats) => stats.vramTotalBytes,
    format: (bytes) => `${(bytes / 1024 ** 2).toFixed(1)} MB`,
  },
];
/** Set on the page while the developer tools are open. */
export const DEV_TOOLS_ATTRIBUTE = 'data-devtools';

/** Messages of the engine, which are not from a script. */
export const ENGINE = 'engine';
const SELF = 'virtual:easel/console';
const INSTALLED = Symbol.for('easel.console');

/** One line of a V8 stack trace, such as `at Rotate.update (http://host/src/rotate.ts:4:9)`. */
const FRAME = /^\s*at (?:async )?(?:(.+?) \()?(\S+?):(\d+):(\d+)\)?\s*$/;
/** How many places of a stack trace a message keeps, for the editor to find their lines. */
const MAX_FRAMES = 20;

/**
 * @typedef {object} ScriptFile
 * @property {string} name - Name of the file without its extension, for messages that no script
 *   of it matches.
 * @property {{ className: string, name: string }[]} scripts - The scripts it registers.
 *
 * @typedef {object} Entry
 * @property {string} type - One of the kinds.
 * @property {string} text
 * @property {string | null} source - The script that printed it, `engine`, or `null` if unknown.
 * @property {number} count - How many times in a row it was printed from the same place.
 * @property {number} [time] - When it was last printed, in milliseconds since 1970.
 *
 * @typedef {object} Frame - A place in a file that the server serves.
 * @property {string} path - The path of its address.
 * @property {number} line - Of the file as it is served, starting at 1, like the column.
 * @property {number} column
 * @property {string} name - The function, such as `Rotate.update`, or empty.
 *
 * @typedef {object} FileLinks - What knows the files of the project.
 * @property {(messages: { text: string, frames: Frame[] }[]) => Promise<Located[]>} locate - Finds
 *   the lines of the files that messages come from.
 * @property {(place: import('../../../shared/problems').StackFrame) => void} open - Shows a line in
 *   the code editor.
 *
 * @typedef {Pick<import('../../../shared/problems').GameMessage, 'text' | 'position' | 'stack'>} Located
 *
 * @typedef {object} Message - What a listener gets each time something is printed.
 * @property {string} type - One of the kinds.
 * @property {string} text
 * @property {string | null} source
 * @property {number} time
 * @property {Frame[]} frames - Where it was printed, the innermost place first.
 *
 * @typedef {object} PaneContent - Something that prints beside the messages.
 * @property {string} title
 * @property {string} status - The line above what it prints.
 * @property {import('../../../shared/programs').ProgramOutput[]} output
 *
 * @typedef {object} Filter
 * @property {string[]} hiddenTypes - Kinds not to show.
 * @property {string[]} only - Show only messages of these sources, unless it is empty.
 * @property {string[]} hide - Do not show messages of these sources.
 * @property {string} search - Text that messages must have, in any case.
 */

/**
 * Starts collecting what the game prints, and adds the console to the page.
 * @param {{ target?: Console, win?: Window, storage?: Storage | null }} [options]
 */
export function installConsole({ target = console, win = window, storage } = {}) {
  if (target[INSTALLED]) return target[INSTALLED];
  const doc = win.document;
  const settingsStorage = storage === undefined ? localStorageOf(win) : storage;
  const settings = loadSettings(settingsStorage);
  /** @type {Map<string, ScriptFile>} Script files by the path of their address. */
  const files = new Map();
  const sources = new Set([ENGINE]);
  /**
   * @type {(Entry & {
   *   row: HTMLElement | null,
   *   countLabel: HTMLElement | null,
   *   timeLabel: HTMLElement | null,
   *   frames: Frame[],
   * })[]}
   */
  let entries = [];
  let added = [];
  /** Entries with a row that does not show yet where they come from. */
  let unlocated = [];
  /** @type {FileLinks | null} */
  let links = null;
  const counts = Object.fromEntries(KINDS.map(({ type }) => [type, 0]));
  let search = '';
  let isListStale = true;
  let isScheduled = false;
  let isRecording = false;
  /** @type {((message: Message) => void)[]} */
  const listeners = [];
  /** @type {Map<string, ReturnType<typeof createPane>>} What is beside the messages. */
  const panes = new Map();

  const ui = createUi(doc, settings);
  doc.body.append(ui.root);
  /** @type {import('playcanvas').AppBase | null} */
  let app = null;
  const fpsMeter = createFpsMeter(win, ui, () => app?.stats);
  let mode = MODES[0];

  const filter = () => ({ ...settings, search });
  const save = () => {
    try {
      const { hiddenTypes, only, hide, height, hiddenPanes, timestamps, frameStats } = settings;
      const saved = { hiddenTypes, only, hide, height, hiddenPanes, timestamps, frameStats };
      settingsStorage?.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // The console works without remembering its filters.
    }
  };

  function record(type, args, error) {
    if (isRecording) return; // printed by the console itself
    isRecording = true;
    try {
      const text = truncate(
        typeof args === 'string' ? args : formatArgs(args, win.location?.origin ?? ''),
      );
      const stacks = [error?.stack, args.find?.(isError)?.stack, callStack()];
      const stack = stacks.filter(Boolean).join('\n');
      const source = sourceOf(stack, files);
      const frames = framesOf(stack);
      add(type, text, source, frames);
      const message = { type, text, source, time: Date.now(), frames };
      for (const listener of listeners) listener(message);
    } catch {
      // A message that cannot be shown should not break the game.
    } finally {
      isRecording = false;
    }
  }

  function add(type, text, source, frames) {
    counts[type] += 1;
    if (source && !sources.has(source)) {
      sources.add(source);
      renderSourceLists();
    }
    const last = entries.at(-1);
    const isRepeat = last && last.type === type && last.text === text && last.source === source;
    // The same message from another caller has a row of its own, to tell them apart.
    if (isRepeat && isSameStack(last.frames, frames)) {
      last.count += 1;
      last.time = Date.now();
      if (last.countLabel) showCount(last.countLabel, last.count);
      if (last.timeLabel) last.timeLabel.textContent = formatTime(last.time);
    } else {
      const labels = { row: null, countLabel: null, timeLabel: null };
      const entry = { type, text, source, count: 1, time: Date.now(), frames, ...labels };
      entries.push(entry);
      if (!isListStale) added.push(entry);
      if (entries.length > MAX_ENTRIES) {
        const [oldest] = entries.splice(0, entries.length - MAX_ENTRIES);
        oldest.row?.remove();
        added = added.filter((item) => item !== oldest);
      }
    }
    schedule();
  }

  function schedule() {
    if (isScheduled) return;
    isScheduled = true;
    const later = win.requestAnimationFrame?.bind(win) ?? ((run) => win.setTimeout(run, 16));
    later(render);
  }

  function render() {
    isScheduled = false;
    renderCounts();
    if (!settings.expanded) {
      isListStale = true;
      added = [];
      return;
    }
    const { list } = ui;
    const isAtBottom = isListAtBottom();
    const current = filter();
    if (isListStale) {
      list.replaceChildren(...entries.filter((e) => isShown(e, current)).map(rowOf));
      list.dataset.empty = entries.length > 0 ? 'No messages match the filters' : 'No messages';
    } else {
      list.append(...added.filter((e) => isShown(e, current)).map(rowOf));
    }
    if (isListStale || isAtBottom) list.scrollTop = list.scrollHeight;
    isListStale = false;
    added = [];
    if (unlocated.length > 0) void locateRows(unlocated.splice(0));
  }

  function isListAtBottom() {
    const { list } = ui;
    return list.scrollTop + list.clientHeight >= list.scrollHeight - 8;
  }

  /** Shows where messages come from, all at once so that the list is laid out once. */
  async function locateRows(batch) {
    const located = await links.locate(batch.map(({ text, frames }) => ({ text, frames })));
    const isAtBottom = isListAtBottom();
    batch.forEach((entry, i) => located[i] && showPlaces(entry, located[i]));
    if (isAtBottom) ui.list.scrollTop = ui.list.scrollHeight;
  }

  /** @param {Located} located */
  function showPlaces({ row, text }, located) {
    const { position, stack } = located;
    if (!position) return;
    const place = linkTo(stack[0], `${position.path.split('/').pop()}:${position.line}`);
    place.classList.add('place');
    place.title = `Open ${position.path}:${position.line} in the code editor`;
    row.querySelector('.main').after(place);

    const parts = linkStack(located.text || text, stack);
    const nodesOf = (list) =>
      list.map((part) => (typeof part === 'string' ? part : linkTo(part.frame, part.text)));
    row.querySelector('.text').replaceChildren(...nodesOf(parts.text));
    // A single call is the place at the end of the row.
    const isKnown = stack.length === 1 || parts.rest.length === 0;
    if (isKnown) return;
    const calls = element(doc, 'div', { className: 'stack', hidden: true });
    calls.append(...nodesOf(parts.rest));
    row.querySelector('.main').append(calls);
    const toggle = row.querySelector('.stack-toggle');
    toggle.disabled = false;
    toggle.addEventListener('click', () => {
      calls.hidden = !calls.hidden;
      toggle.textContent = calls.hidden ? '▸' : '▾';
      toggle.setAttribute('aria-expanded', String(!calls.hidden));
    });
  }

  function linkTo(frame, text) {
    // Not a button, whose text cannot be selected with the rest of the message.
    const link = element(doc, 'span', { className: 'link', textContent: text, tabIndex: 0 });
    link.setAttribute('role', 'link');
    link.title = 'Open in the code editor';
    link.addEventListener('click', () => links.open(frame));
    link.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') links.open(frame);
    });
    return link;
  }

  function rowOf(entry) {
    if (entry.row) return entry.row;
    const row = element(doc, 'div', { className: `row ${entry.type}` });
    const countLabel = element(doc, 'span', { className: 'count' });
    showCount(countLabel, entry.count);
    const text = element(doc, 'span', { className: 'text', textContent: entry.text });
    // Always there, and hidden by the style, so turning the times on does not rebuild the list.
    const timeLabel = element(doc, 'span', {
      className: 'time',
      textContent: formatTime(entry.time),
    });
    const main = element(doc, 'div', { className: 'main' });
    main.append(text);
    row.append(timeLabel, countLabel);
    if (links) {
      const toggle = element(doc, 'button', {
        className: 'stack-toggle',
        textContent: '▸',
        title: 'Show or hide the calls that led here',
        disabled: true, // until it is known that there are any
      });
      toggle.setAttribute('aria-expanded', 'false');
      row.append(toggle);
      if (entry.frames.length > 0 || placesIn(entry.text).length > 0) unlocated.push(entry);
    }
    row.append(main);
    if (entry.source) {
      const source = element(doc, 'button', {
        className: 'source',
        textContent: entry.source,
        title: `Show only messages of ${entry.source}. Alt+click to hide them.`,
      });
      source.addEventListener('click', (event) => {
        addTo(event.altKey ? 'hide' : 'only', entry.source);
      });
      row.append(source);
    }
    entry.row = row;
    entry.countLabel = countLabel;
    entry.timeLabel = timeLabel;
    return row;
  }

  function renderCounts() {
    const badge = ({ type, one, many }) =>
      element(doc, 'span', {
        className: `badge ${type}`,
        textContent: String(counts[type]),
        title: `${counts[type]} ${counts[type] === 1 ? one : many}`,
      });
    ui.badges.replaceChildren(...KINDS.filter(({ type }) => counts[type] > 0).map(badge));
    for (const { type, label } of KINDS) {
      ui.kinds[type].textContent = `${label} ${counts[type]}`;
    }
  }

  function renderFilters() {
    for (const { type } of KINDS) {
      const isOn = !settings.hiddenTypes.includes(type);
      ui.kinds[type].classList.toggle('off', !isOn);
      ui.kinds[type].setAttribute('aria-pressed', String(isOn));
    }
    renderSourceLists();
  }

  function renderSourceLists() {
    for (const list of /** @type {const} */ (['only', 'hide'])) {
      const { chips, select } = ui[list];
      chips.replaceChildren(
        ...settings[list].map((source) => {
          const chip = element(doc, 'button', {
            className: 'chip',
            textContent: `${source} ×`,
            title: `Remove ${source}`,
          });
          chip.addEventListener('click', () => removeFrom(list, source));
          return chip;
        }),
      );
      const choices = [...sources].filter((s) => !settings[list].includes(s)).sort(compareNames);
      const option = (value, text) => element(doc, 'option', { value, textContent: text });
      select.replaceChildren(option('', 'Add…'), ...choices.map((s) => option(s, s)));
      select.value = '';
    }
  }

  function changeFilter() {
    save();
    renderFilters();
    isListStale = true;
    render();
  }

  function addTo(list, source) {
    if (!settings[list].includes(source)) settings[list] = [...settings[list], source];
    // A source cannot be shown only and hidden at once.
    const other = list === 'only' ? 'hide' : 'only';
    settings[other] = settings[other].filter((item) => item !== source);
    changeFilter();
  }

  function removeFrom(list, source) {
    settings[list] = settings[list].filter((item) => item !== source);
    changeFilter();
  }

  /**
   * Shows something that prints beside the messages, or what is new of it.
   * @param {string} key - Under which the user can hide it.
   * @param {PaneContent | null} content - Null takes it away.
   */
  function showPane(key, content) {
    let pane = panes.get(key);
    if (!content) {
      pane?.element.remove();
      pane?.toggle.remove();
      panes.delete(key);
      return;
    }
    if (!pane) {
      pane = createPane(doc, content.title);
      panes.set(key, pane);
      pane.toggle.addEventListener('click', () => {
        const { hiddenPanes } = settings;
        settings.hiddenPanes = hiddenPanes.includes(key)
          ? hiddenPanes.filter((item) => item !== key)
          : [...hiddenPanes, key];
        save();
        renderPane(key, true);
      });
      ui.timeToggle.after(pane.toggle);
      ui.body.append(pane.element);
    }
    pane.content = content;
    renderPane(key);
  }

  /** @param {boolean} [toEnd] - Scrolls to what is newest, also if the user had scrolled up. */
  function renderPane(key, toEnd = false) {
    const { element: pane, toggle, status, output, content, shown } = panes.get(key);
    const isShown = !settings.hiddenPanes.includes(key);
    toggle.classList.toggle('off', !isShown);
    toggle.setAttribute('aria-pressed', String(isShown));
    pane.hidden = !isShown;
    if (!isShown || !settings.expanded) return;
    status.textContent = content.status;
    const isAtEnd = output.scrollHeight - output.scrollTop - output.clientHeight < 8;
    // Writing it again would drop what the user has selected.
    const next = JSON.stringify(content.output);
    if (next !== shown) {
      panes.get(key).shown = next;
      output.replaceChildren(
        ...content.output.map(({ text, isError }) =>
          element(doc, 'span', { className: isError ? 'error' : '', textContent: text }),
        ),
      );
    }
    if (toEnd || isAtEnd) output.scrollTop = output.scrollHeight;
  }

  function renderTimestamps() {
    ui.root.classList.toggle('timestamps', settings.timestamps);
    ui.timeToggle.classList.toggle('off', !settings.timestamps);
    ui.timeToggle.setAttribute('aria-pressed', String(settings.timestamps));
  }

  function renderFrameStats() {
    ui.frameStats.hidden = !settings.frameStats;
    ui.fps.setAttribute('aria-expanded', String(settings.frameStats));
    fpsMeter.showStats(settings.frameStats);
  }

  function setExpanded(isExpanded) {
    settings.expanded = isExpanded;
    ui.root.classList.toggle('expanded', isExpanded);
    if (isExpanded) {
      isListStale = true;
      render();
      for (const key of panes.keys()) renderPane(key, true);
    } else if (ui.root.contains(doc.activeElement)) {
      doc.activeElement.blur(); // give the keys back to the game
    }
  }

  function toggle() {
    mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
    if (mode === 'hidden') setExpanded(false);
    ui.root.hidden = mode === 'hidden';
    ui.fps.hidden = mode !== 'fps';
    if (mode === 'fps') fpsMeter.start();
    else fpsMeter.stop();
  }

  function clear() {
    entries = [];
    added = [];
    for (const type of Object.keys(counts)) counts[type] = 0;
    isListStale = true;
    render();
  }

  // Controls
  ui.bar.addEventListener('click', () => setExpanded(true));
  ui.collapse.addEventListener('click', () => setExpanded(false));
  ui.fps.addEventListener('click', () => {
    settings.frameStats = !settings.frameStats;
    save();
    renderFrameStats();
  });
  ui.clear.addEventListener('click', clear);

  ui.timeToggle.addEventListener('click', () => {
    const { list } = ui;
    const isAtBottom = isListAtBottom();
    settings.timestamps = !settings.timestamps;
    save();
    renderTimestamps();
    // The times can wrap messages onto more lines.
    if (isAtBottom) list.scrollTop = list.scrollHeight;
  });
  for (const { type } of KINDS) {
    ui.kinds[type].addEventListener('click', () => {
      const hidden = settings.hiddenTypes;
      settings.hiddenTypes = hidden.includes(type)
        ? hidden.filter((item) => item !== type)
        : [...hidden, type];
      changeFilter();
    });
  }
  ui.search.addEventListener('input', () => {
    search = ui.search.value;
    isListStale = true;
    render();
  });
  for (const list of ['only', 'hide']) {
    ui[list].select.addEventListener('change', () => {
      if (ui[list].select.value) addTo(list, ui[list].select.value);
    });
  }
  ui.root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setExpanded(false);
  });
  // The game listens to the whole window, but what is typed in the search is not for it.
  for (const type of ['keydown', 'keyup', 'keypress']) {
    ui.root.addEventListener(type, (event) => {
      if (event.target.closest?.('input, select')) event.stopPropagation();
    });
  }
  for (const type of ['mousedown', 'pointerdown', 'wheel', 'contextmenu']) {
    ui.root.addEventListener(type, (event) => event.stopPropagation());
  }
  // Buttons do not take the focus, so the keys keep going to the game after a click.
  ui.root.addEventListener('mousedown', (event) => {
    if (event.target.closest?.('button, .link')) event.preventDefault();
  });
  makeResizable(ui, win, settings, save);
  // Before the game, which may stop the event. It gets the key too.
  win.addEventListener(
    'keydown',
    (event) => {
      if (event.code !== 'Backquote' || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingIn(event.composedPath()[0])) return;
      toggle();
    },
    true,
  );

  // What the game prints
  for (const [method, type] of Object.entries(METHODS)) {
    const nothing = [`console.${method}()`]; // an empty line says too little in a list
    wrap(target, method, (...args) => record(type, args.length > 0 ? args : nothing));
  }
  wrap(target, 'error', (...args) => record('error', args));
  wrap(target, 'assert', (condition, ...args) => {
    if (condition) return;
    const text = args.length > 0 ? `Assertion failed: ${formatArgs(args)}` : 'Assertion failed';
    record('error', text);
  });
  wrap(target, 'clear', clear);
  win.addEventListener('error', (event) => {
    const { error, filename, lineno, colno } = event;
    const where = filename ? `\n    at ${filename}:${lineno}:${colno}` : '';
    const args = isError(error) ? ['Uncaught', error] : [`Uncaught ${event.message}`];
    record('error', args, { stack: `${error?.stack ?? ''}${where}` });
  });
  win.addEventListener('unhandledrejection', (event) => {
    record('error', ['Uncaught (in promise)', event.reason], event.reason);
  });

  renderFilters();
  renderTimestamps();
  renderFrameStats();
  setExpanded(false);
  render();

  const controller = {
    /**
     * Tells which scripts a file registered, so their messages can be told apart.
     * @param {string} path - Relative to the project, such as `src/scripts/rotate.ts`.
     * @param {Function[]} types - The script classes in it.
     */
    addScriptFile(path, types) {
      const name = path
        .split('/')
        .pop()
        .replace(/\.[^.]+$/, '');
      const scripts = types.map((type) => ({
        className: type.name,
        name: type.__name ?? type.scriptName ?? type.name,
      }));
      files.set(addressOf(path), { name, scripts });
      const names = scripts.map((script) => script.name);
      if (scripts.length !== 1) names.push(name);
      for (const source of names) sources.add(source);
      renderSourceLists();
    },
    /**
     * Shows what packages print now.
     * @param {import('../../../shared/package-play').ConsoleInPlay[]} consoles
     */
    showPackages(consoles) {
      const keys = consoles.map(({ key }) => key);
      for (const key of [...panes.keys()]) if (!keys.includes(key)) showPane(key, null);
      for (const { key, title, status, problem, empty, output } of consoles) {
        const nothing = [{ text: empty, isError: false }];
        const now = status ?? problem;
        showPane(key, {
          title,
          status: now === null ? title : `${title} · ${now}`,
          output: output.length > 0 ? output : nothing,
        });
      }
    },
    /**
     * Shows from now on which lines of the project messages come from, and opens them on a click.
     * @param {FileLinks} fileLinks
     */
    linkFiles(fileLinks) {
      links = fileLinks;
    },
    /**
     * Shows what the frames of this app cost, next to the frame rate.
     * @param {import('playcanvas').AppBase} game
     */
    measure(game) {
      app = game;
    },
    /**
     * Calls back each time something is printed from now on.
     * @param {(message: Message) => void} listener
     */
    onMessage(listener) {
      listeners.push(listener);
    },
    /** @returns {Entry[]} */
    get entries() {
      return entries.map(({ type, text, source, count }) => ({ type, text, source, count }));
    },
    get element() {
      return ui.root;
    },
    /** Shows what was printed since the last frame now. */
    flush: render,
    expand: () => setExpanded(true),
    collapse: () => setExpanded(false),
    clear,
  };
  Object.defineProperty(target, INSTALLED, { value: controller, configurable: true });
  return controller;
}

/** True for a field in which the key writes a character. */
function isTypingIn(target) {
  return Boolean(
    target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'),
  );
}

/**
 * The lowest, average and highest frames per second of these frames, or `null` without any. The
 * average is the number of frames over the time they took, not the mean of their rates, which
 * would count short frames as much as long ones.
 * @param {number[]} durations - How long each frame took, in milliseconds.
 */
export function fpsStats(durations) {
  if (durations.length === 0) return null;
  let total = 0;
  let shortest = Infinity;
  let longest = 0;
  for (const duration of durations) {
    total += duration;
    shortest = Math.min(shortest, duration);
    longest = Math.max(longest, duration);
  }
  return {
    min: 1000 / longest,
    avg: (durations.length * 1000) / total,
    max: 1000 / shortest,
  };
}

/**
 * Writes the frame rate of the last seconds onto the page, from `start` to `stop`, and what the
 * frames cost while that is shown.
 * @param {Window} win
 * @param {{ fpsLabel: HTMLElement, frameStatValues: HTMLElement[] }} ui
 * @param {() => import('playcanvas').AppStats | undefined} getStats
 */
function createFpsMeter(win, { fpsLabel, frameStatValues }, getStats) {
  let areStatsShown = false;
  /** Sums of the averages since they were last written, in the order of `FRAME_STATS`. */
  const sums = FRAME_STATS.map(() => 0);
  let summed = 0;
  let run = 0;
  let durations = [];
  let total = 0;
  let last = null;
  let shownAt = null;
  // Frames stop while the page is not visible, which is not a slow frame.
  win.document.addEventListener('visibilitychange', () => {
    last = null;
  });

  function frame(id, time) {
    if (id !== run) return; // stopped
    if (last !== null && time > last) {
      durations.push(time - last);
      total += time - last;
      while (durations.length > 1 && total > FPS_WINDOW) total -= durations.shift();
    }
    last = time;
    if (areStatsShown) addStats();
    shownAt ??= time;
    const stats = time - shownAt >= FPS_REFRESH ? fpsStats(durations) : null;
    if (stats) {
      const [min, avg, max] = [stats.min, stats.avg, stats.max].map(Math.round);
      fpsLabel.textContent = `FPS min ${min} · avg ${avg} · max ${max}`;
      if (areStatsShown) writeStats();
      shownAt = time;
    }
    next(id);
  }

  function next(id) {
    win.requestAnimationFrame((time) => frame(id, time));
  }

  function addStats() {
    const stats = getStats();
    if (!stats) return;
    FRAME_STATS.forEach(({ read, isAverage }, index) => {
      if (isAverage) sums[index] += read(stats);
    });
    summed += 1;
  }

  function writeStats() {
    const stats = getStats();
    FRAME_STATS.forEach(({ read, format, isAverage }, index) => {
      const value = isAverage && summed > 0 ? sums[index] / summed : stats && read(stats);
      frameStatValues[index].textContent = Number.isFinite(value) ? format(value) : '–';
    });
    clearSums();
  }

  function clearSums() {
    sums.fill(0);
    summed = 0;
  }

  return {
    start() {
      run += 1;
      durations = [];
      total = 0;
      last = null;
      shownAt = null;
      fpsLabel.textContent = 'FPS …';
      clearSums();
      if (areStatsShown) writeStats();
      next(run);
    },
    stop() {
      run += 1;
    },
    /** @param {boolean} areShown */
    showStats(areShown) {
      areStatsShown = areShown;
      clearSums();
      if (areShown) writeStats();
    },
  };
}

/** Replaces a method of `console` with one that also calls `listener`. */
function wrap(target, method, listener) {
  const original = target[method];
  if (typeof original !== 'function') return;
  target[method] = (...args) => {
    original.apply(target, args);
    listener(...args);
  };
}

function callStack() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 50; // enough to get past the engine, to the script that called it
  const { stack } = new Error();
  Error.stackTraceLimit = limit;
  return stack ?? '';
}

/**
 * Which script printed a message: the first script in the stack trace, else the engine if it was
 * in there, else `null`.
 * @param {string} stack
 * @param {Map<string, ScriptFile>} files - Script files by the path of their address.
 * @returns {string | null}
 */
export function sourceOf(stack, files) {
  let tool = null;
  for (const line of stack.split('\n')) {
    const frame = parseFrame(line);
    if (!frame || frame.path.includes(SELF)) continue;
    const file = files.get(frame.path);
    if (file) return scriptIn(file, frame.name);
    if (!tool && /playcanvas/i.test(frame.path)) tool = ENGINE;
  }
  return tool;
}

function parseFrame(line) {
  const match = FRAME.exec(line);
  if (!match) return null;
  try {
    return {
      name: (match[1] ?? '').replace(/ \[as [^\]]*\]$/, ''),
      path: decodeURIComponent(new URL(match[2]).pathname),
      line: Number(match[3]),
      column: Number(match[4]),
    };
  } catch {
    return null; // not an address, such as `<anonymous>`
  }
}

/**
 * The places in a stack trace that can be in the project, without the engine and the console. Each
 * is there once: the stack of an error can be in it twice, and a function can call itself.
 * @param {string} stack
 * @returns {Frame[]}
 */
export function framesOf(stack) {
  const frames = [];
  for (const line of stack.split('\n')) {
    const frame = parseFrame(line);
    if (!frame || /\/node_modules\/|virtual:easel\/|playcanvas/i.test(frame.path)) continue;
    const { path, line: row, column, name } = frame;
    if (frames.some((f) => f.path === path && f.line === row && f.column === column)) continue;
    frames.push({ path, line: row, column, name });
    if (frames.length === MAX_FRAMES) break;
  }
  return frames;
}

/** A file can have several scripts in it; the name of the function in the stack tells which. */
function scriptIn(file, functionName) {
  if (file.scripts.length === 1) return file.scripts[0].name;
  const className = functionName.replace(/^new /, '').split('.')[0];
  return file.scripts.find((script) => script.className === className)?.name ?? file.name;
}

/** The path a script file has on the server, as `play-server.ts` serves it. */
function addressOf(path) {
  return path.startsWith('public/') ? path.slice('public'.length) : `/${path}`;
}

/**
 * True if the console shows a message with these filters.
 * @param {Entry} entry
 * @param {Filter} filter
 */
export function isShown(entry, { hiddenTypes, only, hide, search }) {
  if (hiddenTypes.includes(entry.type)) return false;
  if (only.length > 0 && !only.includes(entry.source)) return false;
  if (entry.source && hide.includes(entry.source)) return false;
  return !search || entry.text.toLowerCase().includes(search.toLowerCase());
}

/**
 * Turns what was passed to `console.log` into text, like the console of the developer tools does:
 * with `%s`, `%d`, `%i`, `%f`, `%o`, `%O` and `%c` in the first string.
 * @param {unknown[]} args
 * @param {string} [origin] - Left out of the addresses in stack traces.
 */
export function formatArgs(args, origin = '') {
  let rest = args;
  const parts = [];
  if (typeof args[0] === 'string' && args.length > 1) {
    let next = 1;
    const text = args[0].replace(/%([sdifoOc%])/g, (whole, spec) => {
      if (spec === '%') return '%';
      if (next >= args.length) return whole;
      const value = args[next++];
      if (spec === 'c') return ''; // styles
      if (spec === 's') return typeof value === 'string' ? value : describe(value, origin, 1);
      if (spec === 'd' || spec === 'i') return String(Math.trunc(toNumber(value)));
      if (spec === 'f') return String(toNumber(value));
      return describe(value, origin, 1);
    });
    parts.push(text);
    rest = args.slice(next);
  } else if (typeof args[0] === 'string') {
    parts.push(args[0]);
    rest = args.slice(1);
  }
  for (const value of rest) parts.push(describe(value, origin));
  return parts.join(' ');
}

function toNumber(value) {
  return typeof value === 'number' ? value : Number(typeof value === 'symbol' ? NaN : value);
}

function describe(value, origin, depth = 0, seen = new Set()) {
  if (typeof value === 'string') return depth === 0 ? value : JSON.stringify(value);
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'symbol') return value.toString();
  if (typeof value === 'function') return `ƒ ${value.name || 'anonymous'}()`;
  if (value === null || typeof value !== 'object') return String(value);
  if (isError(value)) {
    return depth === 0 && value.stack ? cleanStack(value.stack, origin) : errorLine(value);
  }
  if (seen.has(value)) return '[Circular]';
  const name = nameOf(value);
  if (depth >= MAX_DEPTH) {
    return Array.isArray(value) ? `Array(${value.length})` : `${name} {…}`;
  }
  seen.add(value);
  try {
    const inner = (item) => describe(item, origin, depth + 1, seen);
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      const items = Array.from(/** @type {ArrayLike<unknown>} */ (value).slice(0, MAX_ITEMS));
      const more = value.length > MAX_ITEMS ? ', …' : '';
      const prefix = Array.isArray(value) ? '' : `${name} `;
      return `${prefix}[${items.map(inner).join(', ')}${more}]`;
    }
    if (value instanceof Map) {
      const items = [...value].slice(0, MAX_ITEMS).map(([k, v]) => `${inner(k)} => ${inner(v)}`);
      return `Map(${value.size}) {${items.join(', ')}${value.size > MAX_ITEMS ? ', …' : ''}}`;
    }
    if (value instanceof Set) {
      const items = [...value].slice(0, MAX_ITEMS).map(inner);
      return `Set(${value.size}) {${items.join(', ')}${value.size > MAX_ITEMS ? ', …' : ''}}`;
    }
    // Vectors, colors and dates say best themselves what they are.
    if (typeof value.toString === 'function' && value.toString !== Object.prototype.toString) {
      return String(value);
    }
    const keys = Object.keys(value);
    const items = keys.slice(0, MAX_ITEMS).map((key) => `${key}: ${inner(read(value, key))}`);
    if (keys.length > MAX_ITEMS) items.push('…');
    return `${name === 'Object' ? '' : `${name} `}{${items.join(', ')}}`;
  } catch {
    return `${name} {…}`;
  } finally {
    seen.delete(value);
  }
}

function read(object, key) {
  try {
    return object[key];
  } catch {
    return '(could not be read)';
  }
}

function nameOf(value) {
  try {
    return value.constructor?.name || 'Object';
  } catch {
    return 'Object';
  }
}

function isError(value) {
  return value instanceof Error;
}

function errorLine(error) {
  return `${error.name}: ${error.message}`;
}

/** Stack traces with shorter addresses: without the server, and the version Vite adds to them. */
function cleanStack(stack, origin) {
  const short = origin ? stack.replaceAll(origin, '') : stack;
  return short.replace(/\?[tv]=[\w.-]+(?=:\d)/g, '');
}

function truncate(text) {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

function showCount(label, count) {
  label.textContent = count > 1 ? String(count) : '';
  label.hidden = count < 2;
}

/** The local time of day, such as `14:03:07.042`. */
function formatTime(time) {
  const date = new Date(time);
  const pad = (value, length = 2) => String(value).padStart(length, '0');
  const clock = [date.getHours(), date.getMinutes(), date.getSeconds()].map((v) => pad(v));
  return `${clock.join(':')}.${pad(date.getMilliseconds(), 3)}`;
}

function formatNumber(value) {
  return value.toLocaleString('en-US');
}

function formatDuration(milliseconds) {
  return `${milliseconds.toFixed(1)} ms`;
}

function compareNames(a, b) {
  return a.localeCompare(b);
}

function localStorageOf(win) {
  try {
    return win.localStorage;
  } catch {
    return null;
  }
}

function loadSettings(storage) {
  let saved = {};
  try {
    saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    // start with the defaults
  }
  const names = (value) =>
    Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
  return {
    expanded: false, // the game comes first
    height: Number.isFinite(saved.height) ? Math.max(MIN_HEIGHT, saved.height) : DEFAULT_HEIGHT,
    hiddenTypes: names(saved.hiddenTypes),
    only: names(saved.only),
    hide: names(saved.hide),
    hiddenPanes: names(saved.hiddenPanes),
    timestamps: saved.timestamps === true,
    frameStats: saved.frameStats === true,
  };
}

function element(doc, tag, properties = {}) {
  return Object.assign(doc.createElement(tag), properties);
}

function createUi(doc, settings) {
  if (!doc.getElementById(`${ROOT_ID}-style`)) {
    doc.head.append(element(doc, 'style', { id: `${ROOT_ID}-style`, textContent: STYLE }));
  }
  doc.getElementById(ROOT_ID)?.remove();
  const root = element(doc, 'div', { id: ROOT_ID });
  root.style.setProperty('--height', `${settings.height}px`);

  const bar = element(doc, 'button', { className: 'bar', title: 'Show the console' });
  const badges = element(doc, 'span', { className: 'badges' });
  bar.append(element(doc, 'span', { textContent: 'Console' }), badges);
  const fps = element(doc, 'button', {
    className: 'fps',
    title: `Frames per second of the last ${FPS_WINDOW / 1000} seconds. Click for more or less.`,
    hidden: true,
  });
  const fpsLabel = element(doc, 'span', { className: 'fps-label' });
  const frameStats = element(doc, 'span', { className: 'frame-stats' });
  const frameStatValues = FRAME_STATS.map(({ label, title }) => {
    const value = element(doc, 'span', { className: 'value' });
    const row = element(doc, 'span', { className: 'frame-stat', title });
    row.append(element(doc, 'span', { className: 'label', textContent: label }), value);
    frameStats.append(row);
    return value;
  });
  fps.append(frameStats, fpsLabel);
  const dock = element(doc, 'div', { className: 'dock' });
  dock.append(bar, fps);

  const panel = element(doc, 'div', { className: 'panel' });
  const resizer = element(doc, 'div', { className: 'resizer', title: 'Drag to resize' });
  const toolbar = element(doc, 'div', { className: 'toolbar' });
  const kinds = {};
  const kindGroup = element(doc, 'span', { className: 'group' });
  for (const { type, label } of KINDS) {
    kinds[type] = element(doc, 'button', {
      className: `kind ${type}`,
      textContent: label,
      title: `Show or hide ${label.toLowerCase()}`,
    });
    kindGroup.append(kinds[type]);
  }
  const search = element(doc, 'input', {
    className: 'search',
    type: 'search',
    placeholder: 'Search',
    spellcheck: false,
  });
  const sourceList = (label, title) => {
    const group = element(doc, 'span', { className: 'group', title });
    const chips = element(doc, 'span', { className: 'chips' });
    const select = element(doc, 'select', { className: 'add', title });
    group.append(element(doc, 'span', { className: 'label', textContent: label }), chips, select);
    return { group, chips, select };
  };
  const only = sourceList('Only', 'Show only messages of these scripts');
  const hide = sourceList('Hide', 'Do not show messages of these scripts');
  const timeToggle = element(doc, 'button', {
    className: 'time-toggle',
    textContent: 'Time',
    title: 'Show or hide the time of each message',
  });
  const clear = element(doc, 'button', { textContent: 'Clear', title: 'Clear the console' });
  const collapse = element(doc, 'button', {
    className: 'collapse',
    textContent: '▾',
    title: 'Hide the console (Esc)',
  });
  const spacer = element(doc, 'span', { className: 'spacer' });
  const actions = [timeToggle, clear, collapse];
  toolbar.append(kindGroup, search, only.group, hide.group, spacer, ...actions);
  const list = element(doc, 'div', { className: 'list' });
  const body = element(doc, 'div', { className: 'body' });
  body.append(list);
  panel.append(resizer, toolbar, body);
  root.append(dock, panel);
  return {
    root,
    bar,
    fps,
    fpsLabel,
    frameStats,
    frameStatValues,
    badges,
    panel,
    resizer,
    kinds,
    search,
    only,
    hide,
    timeToggle,
    clear,
    collapse,
    list,
    body,
  };
}

/** Makes room for something that prints, with the button that shows and hides it. */
function createPane(doc, title) {
  const pane = element(doc, 'div', { className: 'pane' });
  const status = element(doc, 'div', { className: 'status' });
  const output = element(doc, 'pre', { className: 'output' });
  pane.append(status, output);
  const toggle = element(doc, 'button', {
    className: 'pane-toggle',
    textContent: title,
    title: `Show or hide what ${title} prints`,
  });
  return {
    element: pane,
    toggle,
    status,
    output,
    /** @type {PaneContent | null} */
    content: null,
    /** @type {string | null} The output that is on the page. */
    shown: null,
  };
}

function makeResizable(ui, win, settings, save) {
  ui.resizer.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    const move = (moveEvent) => {
      const height = Math.min(win.innerHeight - 40, win.innerHeight - moveEvent.clientY);
      settings.height = Math.max(MIN_HEIGHT, Math.round(height));
      ui.root.style.setProperty('--height', `${settings.height}px`);
    };
    const stop = () => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', stop);
      save();
    };
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', stop);
  });
}

const STYLE = `
#${ROOT_ID} {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2147483000;
  color: #ddd;
  font: 12px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace;
  pointer-events: none;
}
#${ROOT_ID}[hidden], :root[${DEV_TOOLS_ATTRIBUTE}] #${ROOT_ID} { display: none !important; }
#${ROOT_ID} > * { pointer-events: auto; }
#${ROOT_ID} button, #${ROOT_ID} input, #${ROOT_ID} select {
  font: inherit;
  color: inherit;
  background: #2b2b2b;
  border: 1px solid #444;
  border-radius: 4px;
  padding: 1px 6px;
}
#${ROOT_ID} button { cursor: pointer; }
#${ROOT_ID} button:hover { background: #3a3a3a; }
#${ROOT_ID} .dock {
  position: absolute;
  left: 8px;
  bottom: 8px;
  display: flex;
  align-items: flex-end;
  gap: 6px;
}
#${ROOT_ID}.expanded .dock { bottom: calc(100% + 8px); }
#${ROOT_ID} .bar, #${ROOT_ID} .fps {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: 14px;
  background: rgba(30, 30, 30, 0.85);
}
#${ROOT_ID} .fps { flex-direction: column; align-items: stretch; gap: 2px; white-space: pre; }
#${ROOT_ID} .fps[hidden], #${ROOT_ID} .frame-stats[hidden] { display: none; }
#${ROOT_ID} .frame-stats { padding-bottom: 2px; border-bottom: 1px solid #444; }
#${ROOT_ID} .frame-stat { display: flex; justify-content: space-between; gap: 16px; }
#${ROOT_ID} .badges { display: flex; gap: 4px; }
#${ROOT_ID} .badges:empty { display: none; }
#${ROOT_ID} .badge, #${ROOT_ID} .count {
  min-width: 8px;
  padding: 0 6px;
  border-radius: 9px;
  color: #111;
  background: #9a9a9a;
  font-weight: 600;
  text-align: center;
}
#${ROOT_ID} .badge.info { background: #5aaeff; }
#${ROOT_ID} .badge.warn { background: #f0b429; }
#${ROOT_ID} .badge.error { background: #ff5c5c; color: #fff; }
#${ROOT_ID} .panel {
  display: none;
  flex-direction: column;
  height: var(--height);
  max-height: calc(100vh - 40px);
  background: rgba(24, 24, 24, 0.96);
  border-top: 1px solid #444;
}
#${ROOT_ID}.expanded .panel { display: flex; }
#${ROOT_ID}.expanded .bar { display: none; }
#${ROOT_ID} .resizer { height: 6px; margin-top: -4px; cursor: ns-resize; }
#${ROOT_ID} .toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 2px 8px 6px;
  border-bottom: 1px solid #333;
}
#${ROOT_ID} .group { display: flex; align-items: center; gap: 4px; }
#${ROOT_ID} .label { color: #888; }
#${ROOT_ID} .chips { display: contents; }
#${ROOT_ID} .chip { background: #34465a; border-color: #4b6582; }
#${ROOT_ID} .kind.info { color: #8cc8ff; }
#${ROOT_ID} .kind.warn { color: #f5d37a; }
#${ROOT_ID} .kind.error { color: #ff9a9a; }
#${ROOT_ID} .kind.off { opacity: 0.45; text-decoration: line-through; }
#${ROOT_ID} .search { width: 160px; }
#${ROOT_ID} .spacer { flex: 1; }
#${ROOT_ID} .pane-toggle.off, #${ROOT_ID} .time-toggle.off {
  opacity: 0.45;
  text-decoration: line-through;
}
#${ROOT_ID} .body { flex: 1; display: flex; min-height: 0; }
#${ROOT_ID} .list { flex: 1; min-width: 0; overflow: auto; }
#${ROOT_ID} .pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid #444;
}
#${ROOT_ID} .pane[hidden] { display: none; }
#${ROOT_ID} .pane .status {
  padding: 1px 8px;
  color: #888;
  border-bottom: 1px solid #2c2c2c;
}
#${ROOT_ID} .pane .output {
  flex: 1;
  margin: 0;
  padding: 2px 8px;
  overflow: auto;
  font: inherit;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
#${ROOT_ID} .pane .error { color: #ff9a9a; }
#${ROOT_ID} .list, #${ROOT_ID} .pane .output {
  scrollbar-width: thin;
  scrollbar-color: #4a4a4a transparent;
}
#${ROOT_ID} .list:empty::before {
  content: attr(data-empty);
  display: block;
  padding: 6px 8px;
  color: #777;
}
#${ROOT_ID} .row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  column-gap: 8px;
  padding: 1px 8px;
  border-bottom: 1px solid #2c2c2c;
}
#${ROOT_ID} .row.info { color: #8cc8ff; }
#${ROOT_ID} .row.warn { color: #f5d37a; background: rgba(240, 180, 41, 0.08); }
#${ROOT_ID} .row.error { color: #ff9a9a; background: rgba(255, 80, 80, 0.1); }
#${ROOT_ID} .row .main {
  /* With less room than this, what follows the message goes to a line of its own. */
  flex: 1 1 min(30ch, 60%);
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
#${ROOT_ID} .row .stack { padding: 2px 0 4px 12px; color: #999; }
#${ROOT_ID} .row .stack[hidden] { display: none; }
#${ROOT_ID} .row .stack-toggle {
  flex: none;
  width: 12px;
  padding: 0;
  border: none;
  background: none;
  color: #888;
}
#${ROOT_ID} .row .stack-toggle:hover { color: #ddd; background: none; }
#${ROOT_ID} .row .stack-toggle:disabled { visibility: hidden; }
#${ROOT_ID} .row .link { cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
#${ROOT_ID} .row .link:hover, #${ROOT_ID} .row .link:focus-visible { color: #fff; }
#${ROOT_ID} .row .place { flex: none; margin-left: auto; color: #888; text-decoration: none; }
#${ROOT_ID} .row .place:hover { text-decoration: underline; }
#${ROOT_ID} .row .time { display: none; color: #777; }
#${ROOT_ID}.timestamps .row .time { display: inline; }
#${ROOT_ID} .row .place + .source { margin-left: 0; }
#${ROOT_ID} .row .source {
  max-width: 100%;
  margin-left: auto;
  overflow-wrap: anywhere;
  text-align: right;
  padding: 0;
  border: none;
  background: none;
  color: #888;
}
#${ROOT_ID} .row .source:hover { color: #ddd; text-decoration: underline; background: none; }
`;
