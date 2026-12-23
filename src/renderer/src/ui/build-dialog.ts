import type { BuildFormat, BuildOptions, BuildState } from '../../../shared/build';
import type { BuildBridge } from '../../../shared/ipc';
import { h } from './dom';
import { formatSize } from './project-details';
import { reasonOf } from './reason-of';
import { button, field } from './settings-dialog';

export interface BuildContext {
  /** True if the open scene has changes that are not in its file, which the build reads. */
  isDirty(): boolean;
  /** Saves the open scene. False if the user cancelled or it failed. */
  save(): Promise<boolean>;
  /** Resolves once the files that the editor changed are written. */
  settled(): Promise<void>;
  /** Where the user built to before. Empty for the default. */
  destinations(): Record<BuildFormat, string>;
  remember(destinations: Record<BuildFormat, string>): void;
}

/**
 * The Build button of the toolbar and its dialog, which makes a finished web build of the game in
 * a folder or zip file, with chosen scenes and start scene.
 */
export class BuildDialog {
  readonly button: HTMLButtonElement;
  private dialog: HTMLDialogElement | null = null;
  private isBuilding = false;

  constructor(
    private readonly bridge: BuildBridge,
    private readonly context: BuildContext,
    private readonly notify: (message: string) => void,
  ) {
    this.button = h('button', {
      class: 'space-button',
      text: 'Build',
      title: 'Make a finished web build of the game (Ctrl+Shift+B)',
      attrs: { type: 'button' },
    });
    this.button.addEventListener('click', () => void this.open());
  }

  async open(): Promise<void> {
    if (this.dialog) {
      // One that is building can be closed, and comes back as it was.
      if (!this.dialog.isConnected) this.show(this.dialog);
      return;
    }
    let state: BuildState;
    try {
      await this.context.settled();
      state = await this.bridge.read();
    } catch (error) {
      this.notify(`Could not prepare a build: ${reasonOf(error)}`);
      return;
    }
    if (this.dialog) return;
    this.dialog = this.create(state);
    this.show(this.dialog);
  }

  private show(dialog: HTMLDialogElement): void {
    document.body.append(dialog);
    dialog.showModal();
  }

  private create(state: BuildState): HTMLDialogElement {
    const excluded = new Set(state.excludedScenes);
    let scenes = state.scenes;
    let startScene = state.startScene;
    let format = state.format;
    const saved = this.context.destinations();
    const destinations: Record<BuildFormat, string> = {
      folder: saved.folder || state.destinations.folder,
      zip: saved.zip || state.destinations.zip,
    };

    const list = h('div', { class: 'build-scenes' });
    const start = h('select');
    const startField = field('Start scene', start);
    const output = h('select');
    output.add(new Option('Folder', 'folder'));
    output.add(new Option('Zip file', 'zip'));
    output.value = format;
    const destination = h('input', {
      attrs: { 'aria-label': 'Destination', spellcheck: 'false' },
    });
    destination.value = destinations[format];
    const choose = button('Choose…', () => void chooseDestination());
    const unsaved = h('p', {
      class: 'build-unsaved',
      text: 'The open scene has unsaved changes. Building saves it first.',
    });
    const issue = h('p', { class: 'build-issue', attrs: { role: 'alert' } });
    const status = h('span', { attrs: { role: 'status' } });
    const unusedTitle = h('summary');
    const unusedList = h('ul');
    const unused = h(
      'details',
      { class: 'build-unused' },
      unusedTitle,
      h('p', {
        text: 'No scene in the build, setting or script names these. If a script does load one, give it a tag in the Inspector to keep it.',
      }),
      unusedList,
    );
    unused.hidden = true;
    const reveal = button('Show in Folder', () => {
      this.bridge.show().catch((error: unknown) => (issue.textContent = reasonOf(error)));
    });
    reveal.hidden = true;
    const build = h('button', { attrs: { type: 'submit' } });
    const page = h(
      'div',
      { class: 'build-page' },
      h('fieldset', {}, h('legend', { text: 'Scenes in the build' }), list),
      startField,
      field('Output', output),
      h(
        'label',
        {},
        h('span', { text: 'Destination' }),
        h('span', { class: 'build-destination' }, destination, choose),
      ),
      h('p', {
        text: 'The game is built from the saved files, with only the assets that the chosen scenes, the settings and the code use. Put it on a web server: a browser does not run it from a file on disk.',
      }),
      unsaved,
      issue,
      unused,
    );

    const included = (): string[] => scenes.filter((scene) => !excluded.has(scene));
    const refresh = (): void => {
      const chosen = included();
      if (startScene === null || !chosen.includes(startScene)) startScene = chosen[0] ?? null;
      start.replaceChildren(
        ...chosen.map((scene) => h('option', { text: sceneName(scene), attrs: { value: scene } })),
      );
      start.value = startScene ?? '';
      startField.hidden = scenes.length === 0;
      unsaved.hidden = !this.context.isDirty();
      build.textContent = this.context.isDirty() ? 'Save and Build' : 'Build';
      const isMissing = scenes.length > 0 && chosen.length === 0;
      build.disabled = this.isBuilding || isMissing || destination.value.trim() === '';
      if (isMissing) status.textContent = 'Choose at least one scene.';
      else if (status.textContent === 'Choose at least one scene.') status.textContent = '';
    };
    const listScenes = (): void => {
      list.replaceChildren(
        ...scenes.map((scene) => {
          const input = h('input', { attrs: { type: 'checkbox', value: scene } });
          input.checked = !excluded.has(scene);
          input.addEventListener('change', () => {
            if (input.checked) excluded.delete(scene);
            else excluded.add(scene);
            refresh();
          });
          return h('label', {}, input, h('span', { text: sceneName(scene) }));
        }),
      );
      if (scenes.length === 0) {
        list.append(h('p', { text: 'This project has no scenes. It is built as it is.' }));
      }
    };
    const setBusy = (isBusy: boolean): void => {
      this.isBuilding = isBusy;
      page.inert = isBusy;
      dialog.setAttribute('aria-busy', String(isBusy));
      refresh();
    };
    const chooseDestination = async (): Promise<void> => {
      const current = format;
      try {
        const path = await this.bridge.chooseDestination(current, destination.value);
        if (path === null) return;
        destinations[current] = path;
        if (format === current) destination.value = path;
        refresh();
      } catch (error) {
        issue.textContent = reasonOf(error);
      }
    };

    const run = async (): Promise<void> => {
      issue.textContent = '';
      reveal.hidden = true;
      unused.hidden = true;
      setBusy(true);
      try {
        if (this.context.isDirty()) {
          status.textContent = 'Saving…';
          if (!(await this.context.save())) {
            status.textContent = '';
            return;
          }
          await this.context.settled();
          // A scene that was saved for the first time is new in the list, and so is included.
          scenes = (await this.bridge.read()).scenes;
          listScenes();
          refresh();
        }
        status.textContent = 'Building…';
        const options: BuildOptions = {
          scenes: included(),
          startScene,
          format,
          destination: destinations[format],
        };
        // Kept empty while it is the default, so that the name of the project can still change it.
        const chosen = (key: BuildFormat): string =>
          destinations[key] === state.destinations[key] ? '' : destinations[key];
        this.context.remember({ folder: chosen('folder'), zip: chosen('zip') });
        const result = await this.bridge.run(options);
        const count = (files: number): string => (files === 1 ? '1 file' : `${files} files`);
        const done = `Built ${count(result.files)} (${formatSize(result.bytes)}) into ${result.path}`;
        status.textContent = done;
        reveal.hidden = false;
        const { files, bytes } = result.unused;
        unused.hidden = files.length === 0;
        unused.open = false;
        unusedTitle.textContent = `Left out ${count(files.length)} that the game does not use (${formatSize(bytes)})`;
        unusedList.replaceChildren(...files.map((path) => h('li', { text: path })));
        if (!dialog.isConnected) this.notify(done);
      } catch (error) {
        status.textContent = '';
        issue.textContent = reasonOf(error);
        if (!dialog.isConnected) this.notify(`Could not build the game: ${reasonOf(error)}`);
      } finally {
        setBusy(false);
        // Closed meanwhile, so the next one reads the project again.
        if (!dialog.isConnected) this.dialog = null;
      }
    };

    const form = h(
      'form',
      {},
      h('h2', { text: 'Build Game' }),
      page,
      h(
        'footer',
        {},
        status,
        reveal,
        button('Close', () => dialog.close()),
        build,
      ),
    );
    const dialog = h(
      'dialog',
      { class: 'game-settings build-dialog', attrs: { 'aria-label': 'Build Game' } },
      form,
    );

    start.addEventListener('change', () => (startScene = start.value));
    output.addEventListener('change', () => {
      format = output.value as BuildFormat;
      destination.value = destinations[format];
      refresh();
    });
    destination.addEventListener('input', () => {
      destinations[format] = destination.value;
      refresh();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!build.disabled) void run();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      // The next one reads the project again.
      if (!this.isBuilding) this.dialog = null;
    });
    listScenes();
    refresh();
    return dialog;
  }
}

/** Scenes are in `public`, so that goes without saying. */
function sceneName(path: string): string {
  return path.replace(/^public\//, '').replace(/\.scene\.json$/, '');
}
