import type { SettingsBridge } from '../../../shared/ipc';
import {
  KNOWN_CODE_EDITORS,
  knownCodeEditor,
  MAX_LOOK_SENSITIVITY,
  MIN_LOOK_SENSITIVITY,
  type SettingsChange,
  type SettingsState,
} from '../../../shared/settings';
import { h } from '../ui/dom';
import './settings.css';

/** The value of the choice for a program that is not one of the known editors. */
export const OTHER_PROGRAM = 'other';

/** A group of settings: its button on the left, and what it shows on the right. */
interface Tab {
  button: HTMLButtonElement;
  panel: HTMLElement;
}

/**
 * The Settings window: the preferences of the user for all projects, and the shared settings of the
 * project that is open, in tabs. Every change is saved right away; there is no OK button.
 */
export class SettingsPage {
  readonly element: HTMLElement;
  private state: SettingsState | null = null;
  /** True while the user has chosen Other program, also before they gave one. */
  private isOtherProgram = false;

  private readonly tabs: Tab[];
  private readonly projectTab: Tab;
  /** The tab that is shown. */
  private selected: Tab;

  private readonly editorSelect = h('select', {
    class: 'select-input settings-input',
    attrs: { id: 'settings-code-editor' },
  });
  private readonly programRow: HTMLElement;
  private readonly programInput = h('input', {
    class: 'text-input settings-input',
    attrs: {
      id: 'settings-program',
      type: 'text',
      spellcheck: 'false',
      placeholder: 'A command, like nvim-qt, or the path of a program',
    },
  });
  private readonly editorStatus = h('p', { class: 'settings-status' });

  private readonly lookInput = h('input', {
    class: 'settings-slider',
    attrs: {
      id: 'settings-look-sensitivity',
      type: 'range',
      min: String(MIN_LOOK_SENSITIVITY),
      max: String(MAX_LOOK_SENSITIVITY),
      step: '0.05',
    },
  });
  private readonly lookValue = h('output', {
    class: 'settings-value',
    attrs: { for: 'settings-look-sensitivity' },
  });

  private readonly backgroundInput = h('input', {
    attrs: {
      id: 'settings-draw-less-in-background',
      type: 'checkbox',
      'aria-describedby': 'settings-draw-less-in-background-hint',
    },
  });

  private readonly monitorSelect = h('select', {
    class: 'select-input settings-input',
    attrs: { id: 'settings-monitor', 'aria-describedby': 'settings-monitor-hint' },
  });
  private readonly monitorHint = h('p', {
    class: 'settings-hint',
    attrs: { id: 'settings-monitor-hint' },
  });

  private readonly projectTitle = h('h2', { class: 'settings-heading' });
  private readonly projectPath = h('p', { class: 'settings-hint' });
  private readonly startSceneSelect = h('select', {
    class: 'select-input settings-input',
    attrs: { id: 'settings-start-scene' },
  });

  private readonly error = h('p', { class: 'settings-error', attrs: { role: 'alert' } });

  constructor(private readonly bridge: SettingsBridge) {
    this.editorSelect.append(
      ...KNOWN_CODE_EDITORS.map((editor) =>
        h('option', { text: editor.label, attrs: { value: editor.name } }),
      ),
      h('option', { text: 'Other program…', attrs: { value: OTHER_PROGRAM } }),
    );
    this.editorSelect.addEventListener('change', () => this.chooseEditor());

    const browse = h('button', {
      class: 'settings-button',
      text: 'Browse…',
      attrs: { type: 'button' },
    });
    browse.addEventListener('click', () => void this.browse());
    this.programInput.addEventListener('change', () => {
      void this.save({ kind: 'code-editor', value: this.programInput.value });
    });
    this.programRow = row('Program', 'settings-program', this.programInput, browse);

    // The number follows the slider while it is dragged; it is saved when it is let go.
    this.lookInput.addEventListener('input', () => this.showLookValue());
    this.lookInput.addEventListener('change', () => {
      void this.save({ kind: 'look-sensitivity', value: this.lookInput.valueAsNumber });
    });

    this.backgroundInput.addEventListener('change', () => {
      void this.save({ kind: 'draw-less-in-background', value: this.backgroundInput.checked });
    });

    this.monitorSelect.addEventListener('change', () => {
      const value = this.monitorSelect.value;
      void this.save({ kind: 'monitor', value: value === '' ? null : Number(value) });
    });

    this.startSceneSelect.addEventListener('change', () => {
      const path = this.startSceneSelect.value;
      void this.save({ kind: 'start-scene', path: path === '' ? null : path });
    });

    const codeEditorTab = createTab(
      'code-editor',
      'Code Editor',
      h('h2', { class: 'settings-heading', text: 'Code Editor' }),
      h('p', {
        class: 'settings-hint',
        text: 'Opens scripts and other code files of every project. Saved for you only.',
      }),
      row('Editor', 'settings-code-editor', this.editorSelect),
      this.programRow,
      this.editorStatus,
    );
    const sceneViewTab = createTab(
      'scene-view',
      'Scene View',
      h('h2', { class: 'settings-heading', text: 'Scene View' }),
      h('p', {
        class: 'settings-hint',
        text: 'How the Scene view of every project works. Saved for you only.',
      }),
      row('Look sensitivity', 'settings-look-sensitivity', this.lookInput, this.lookValue),
      h('p', {
        class: 'settings-hint',
        text: 'How fast the camera turns when you look around or orbit with the mouse.',
      }),
      h(
        'label',
        { class: 'settings-check' },
        this.backgroundInput,
        'Draw less while you use another window',
      ),
      h('p', {
        class: 'settings-hint',
        text:
          'The Scene view then draws about 4 times per second instead of every frame, which ' +
          'leaves more of the graphics card to your game.',
        attrs: { id: 'settings-draw-less-in-background-hint' },
      }),
    );
    const displayTab = createTab(
      'display',
      'Display',
      h('h2', { class: 'settings-heading', text: 'Display' }),
      h('p', {
        class: 'settings-hint',
        text: 'Choose where the project list, editor, Settings and Play windows open for all projects. Open windows stay where they are.',
      }),
      row('Monitor', 'settings-monitor', this.monitorSelect),
      this.monitorHint,
    );
    this.projectTab = createTab(
      'project',
      'Project',
      this.projectTitle,
      this.projectPath,
      row('Start scene', 'settings-start-scene', this.startSceneSelect),
      h('p', {
        class: 'settings-hint',
        text:
          'Opens for someone who has not opened the project before; after that, each person gets ' +
          'the scene they had open last.',
      }),
    );
    this.tabs = [codeEditorTab, sceneViewTab, displayTab, this.projectTab];
    this.selected = codeEditorTab;
    for (const tab of this.tabs) tab.button.addEventListener('click', () => this.select(tab));

    const tabList = h(
      'nav',
      {
        class: 'settings-tabs',
        attrs: { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Settings' },
      },
      ...this.tabs.map((tab) => tab.button),
    );
    tabList.addEventListener('keydown', (event) => this.moveBetweenTabs(event));

    this.element = h(
      'main',
      { class: 'settings' },
      tabList,
      h('div', { class: 'settings-content' }, ...this.tabs.map((tab) => tab.panel), this.error),
    );
    this.render();
  }

  /** Reads the settings again, as they can have changed in the files or the project. */
  async refresh(): Promise<void> {
    try {
      this.state = await this.bridge.read();
      this.error.textContent = '';
    } catch (error) {
      this.error.textContent = `The settings could not be read: ${messageOf(error)}`;
    }
    this.render();
  }

  private select(tab: Tab): void {
    this.selected = tab;
    this.render();
  }

  /** The arrow keys, `Home` and `End` go from tab to tab. */
  private moveBetweenTabs(event: KeyboardEvent): void {
    const tabs = this.tabs.filter((tab) => !tab.button.hidden);
    const current = tabs.indexOf(this.selected);
    const indices: Record<string, number> = {
      ArrowUp: (current + tabs.length - 1) % tabs.length,
      ArrowDown: (current + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    const tab = tabs[indices[event.key] ?? -1];
    if (!tab) return;
    event.preventDefault();
    this.select(tab);
    tab.button.focus();
  }

  private chooseEditor(): void {
    const value = this.editorSelect.value;
    this.isOtherProgram = value === OTHER_PROGRAM;
    if (!this.isOtherProgram) {
      void this.save({ kind: 'code-editor', value });
      return;
    }
    // A program the user typed before stays; a known editor is not one.
    const current = this.state?.codeEditor.value ?? '';
    this.programInput.value = knownCodeEditor(current) ? '' : current;
    this.render();
    this.programInput.focus();
  }

  private async browse(): Promise<void> {
    const path = await this.bridge.chooseProgram();
    if (path === null) return;
    this.isOtherProgram = true;
    this.programInput.value = path;
    await this.save({ kind: 'code-editor', value: path });
  }

  private async save(change: SettingsChange): Promise<void> {
    try {
      this.state = await this.bridge.change(change);
      this.error.textContent = '';
    } catch (error) {
      this.error.textContent = `Could not save: ${messageOf(error)}`;
    }
    this.render();
  }

  private render(): void {
    this.renderTabs();
    const state = this.state;
    if (!state) return;
    this.renderCodeEditor(state.codeEditor);
    this.lookInput.value = String(state.sceneView.lookSensitivity);
    this.showLookValue();
    this.backgroundInput.checked = state.sceneView.drawLessInBackground;
    this.renderMonitor(state);
    this.renderProject(state.project);
  }

  private showLookValue(): void {
    this.lookValue.textContent = `${this.lookInput.valueAsNumber.toFixed(2)}×`;
  }

  private renderTabs(): void {
    this.projectTab.button.hidden = !this.state?.project;
    // Without a project there is no tab for it, so the first one takes its place.
    if (this.selected.button.hidden) this.selected = this.tabs[0]!;
    for (const tab of this.tabs) {
      const isSelected = tab === this.selected;
      tab.button.setAttribute('aria-selected', String(isSelected));
      tab.button.tabIndex = isSelected ? 0 : -1;
      // Nothing to show until the settings were read.
      tab.panel.hidden = !this.state || !isSelected;
    }
  }

  private renderCodeEditor({ value, command, found }: SettingsState['codeEditor']): void {
    const known = knownCodeEditor(value);
    const isOther = this.isOtherProgram || known === null;
    this.editorSelect.value = isOther ? OTHER_PROGRAM : known.name;
    this.programRow.hidden = !isOther;
    // What the user is typing stays, and a name of a known editor is no program.
    if (known === null && document.activeElement !== this.programInput) {
      this.programInput.value = value;
    }
    if (isOther && this.programInput.value.trim() === '') {
      this.editorStatus.className = 'settings-status';
      this.editorStatus.textContent =
        'Type the command of the editor, or choose its program with Browse…. Until then, ' +
        `${known?.label ?? command} is used.`;
      return;
    }
    const isPath = /[\\/]/.test(command);
    this.editorStatus.className = found ? 'settings-status found' : 'settings-status missing';
    if (found) {
      this.editorStatus.textContent = isPath ? `Starts ${found}` : `Starts ${command}: ${found}`;
    } else if (isPath) {
      this.editorStatus.textContent = `${command} does not exist.`;
    } else {
      this.editorStatus.textContent =
        `"${command}" was not found on the PATH. Install the editor with its command-line ` +
        'command, or choose its program with Other program….';
    }
  }

  private renderMonitor({ monitorId, monitors }: SettingsState): void {
    const options = [h('option', { text: 'Automatic', attrs: { value: '' } })];
    for (const [index, { id, label, width, height, primary }] of monitors.entries()) {
      const name = `${index + 1}. ${label || 'Monitor'}${primary ? ' (primary)' : ''}`;
      options.push(
        h('option', {
          text: `${name} · ${width} × ${height}`,
          attrs: { value: String(id) },
        }),
      );
    }
    if (monitorId !== null && !monitors.some(({ id }) => id === monitorId)) {
      options.push(
        h('option', {
          text: 'Saved monitor (disconnected)',
          attrs: { value: String(monitorId) },
        }),
      );
      this.monitorHint.textContent =
        'Easel will use the primary monitor until the saved monitor reconnects.';
    } else {
      this.monitorHint.textContent =
        'Monitors are listed from left to right, then top to bottom. Automatic remembers the editor and Play positions separately.';
    }
    this.monitorSelect.replaceChildren(...options);
    this.monitorSelect.value = monitorId === null ? '' : String(monitorId);
  }

  private renderProject(project: SettingsState['project']): void {
    if (!project) return;
    this.projectTitle.textContent = `Project: ${project.name}`;
    this.projectPath.textContent =
      'Shared with everyone who works on the project, in .easel/project.json.';
    this.projectPath.title = project.path;

    const { startScene, defaultStartScene, scenes } = project;
    const options: HTMLOptionElement[] = [
      h('option', { text: `Default (${defaultStartScene})`, attrs: { value: '' } }),
      ...scenes.map((scene) => h('option', { text: scene, attrs: { value: scene } })),
    ];
    if (startScene !== null && !scenes.includes(startScene)) {
      const missing = `${startScene} (not found)`;
      options.push(h('option', { text: missing, attrs: { value: startScene } }));
    }
    this.startSceneSelect.replaceChildren(...options);
    this.startSceneSelect.value = startScene ?? '';
  }
}

function createTab(id: string, label: string, ...contents: HTMLElement[]): Tab {
  const button = h('button', {
    class: 'settings-tab',
    text: label,
    attrs: {
      type: 'button',
      role: 'tab',
      id: `settings-tab-${id}`,
      'aria-controls': `settings-panel-${id}`,
    },
  });
  const panel = h(
    'section',
    {
      class: 'settings-section',
      attrs: {
        role: 'tabpanel',
        id: `settings-panel-${id}`,
        'aria-labelledby': `settings-tab-${id}`,
      },
    },
    ...contents,
  );
  return { button, panel };
}

/** A label and its control, on one line. */
function row(label: string, id: string, ...controls: HTMLElement[]): HTMLElement {
  return h(
    'div',
    { class: 'settings-row' },
    h('label', { class: 'settings-label', text: label, attrs: { for: id } }),
    ...controls,
  );
}

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Electron puts this before the message of an error thrown in the main process.
  return message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '');
}

/** Shows the Settings window's page. */
export function startSettings(root: HTMLElement): void {
  const bridge = window.easel?.settings;
  if (!bridge) {
    root.append('Settings need the desktop app.');
    return;
  }
  document.title = 'Settings';
  const page = new SettingsPage(bridge);
  root.append(page.element);
  window.addEventListener('focus', () => void page.refresh());
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') window.close();
  });
  void page.refresh();
}
