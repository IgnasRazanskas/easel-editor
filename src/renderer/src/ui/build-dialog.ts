import {
  isVersion,
  nextVersion,
  type BuildDestinations,
  type BuildFormat,
  type BuildOptions,
  type BuildProgress,
  type BuildState,
  type VersionPart,
} from '../../../shared/build';
import type { BuildBridge } from '../../../shared/ipc';
import { BuildHistory, listed } from './build-history';
import { destinationField, StepSection, type PackageStep } from './build-steps';
import { h } from './dom';
import { icon } from './icons';
import { formatSize } from './project-details';
import { reasonOf } from './reason-of';
import { askToConfirm, button, field } from './settings-dialog';

export interface BuildContext {
  /** True if the open scene has changes that are not in its file, which the build reads. */
  isDirty(): boolean;
  /** Saves the open scene. False if the user cancelled or it failed. */
  save(): Promise<boolean>;
  /** Resolves once the files that the editor changed are written. */
  settled(): Promise<void>;
  /** Where the user built to before. Empty for the default. */
  destinations(): BuildDestinations;
  /** What packages add to builds now. */
  steps(): readonly PackageStep[];
  /** Like {@link destinations} for steps of packages, by their keys. */
  stepDestinations(): Readonly<Record<string, string>>;
  remember(destinations: BuildDestinations, steps: Record<string, string>): void;
}

/**
 * The Build button of the toolbar and its dialog, which makes a finished web build of the game in
 * a folder or zip file, with chosen scenes and start scene. For a multiplayer game it also makes the
 * finished server, in a folder of its own. Each build has a version, and is kept in the history.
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
    const destinations: BuildDestinations = {
      folder: saved.folder || state.destinations.folder,
      zip: saved.zip || state.destinations.zip,
      server: saved.server || state.destinations.server,
    };

    let { lastVersion } = state;
    const iconOf = (key: string): SVGElement =>
      (this.context.steps().find((step) => step.key === key)?.icon ?? (() => icon('puzzle')))();
    const history = new BuildHistory(this.bridge, state.builds, iconOf, () => refreshVersion());
    const version = h('input', {
      attrs: { type: 'text', 'aria-label': 'Version', spellcheck: 'false', maxlength: '20' },
    });
    const steps = h(
      'div',
      { class: 'build-formats', attrs: { role: 'radiogroup', 'aria-label': 'Next version' } },
      ...Object.entries({ patch: 'Patch', minor: 'Minor', major: 'Major' }).map(([value, name]) =>
        h(
          'label',
          {},
          h('input', { attrs: { type: 'radio', name: 'build-step', value } }),
          h('span', { text: name }),
        ),
      ),
    );
    const stepInputs = [...steps.querySelectorAll('input')];
    const versionNote = h('p');
    /** Fills in the version that the chosen step leads to, unless the user typed one. */
    const refreshVersion = (): void => {
      const step = stepInputs.find((input) => input.checked);
      if (step) {
        version.value = nextVersion(lastVersion, step.value as VersionPart, history.versions);
      }
      refresh();
    };
    stepInputs[0]!.checked = true;

    const list = h('div', { class: 'build-scenes' });
    const start = h('select');
    const startField = field('Start scene', start);
    startField.className = 'build-field';
    const sceneCount = h('span', { class: 'build-count' });
    const formats = h(
      'div',
      { class: 'build-formats', attrs: { role: 'radiogroup', 'aria-label': 'Output' } },
      ...Object.entries({ folder: 'Folder', zip: 'Zip file' }).map(([value, name]) => {
        const input = h('input', { attrs: { type: 'radio', name: 'build-format', value } });
        input.checked = value === format;
        return h('label', {}, input, h('span', { text: name }));
      }),
    );
    const destination = h('input', {
      attrs: { 'aria-label': 'Destination', spellcheck: 'false' },
    });
    destination.value = destinations[format];
    const choose = button('Choose…', () => void chooseDestination(format));
    const withServer = h('input', {
      class: 'build-switch',
      attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Build the server too' },
    });
    withServer.checked = state.server?.isIncluded ?? false;
    const serverDestination = h('input', {
      attrs: { 'aria-label': 'Server destination', spellcheck: 'false' },
    });
    serverDestination.value = destinations.server;
    const chooseServer = button('Choose…', () => void chooseDestination('server'));
    const serverPlace = destinationField(serverDestination, chooseServer);
    const serverFields = h(
      'section',
      { class: 'build-server' },
      h(
        'label',
        { class: 'build-heading' },
        icon('server'),
        h('h3', { text: 'Multiplayer server' }),
        withServer,
      ),
      h('p', {
        text: `Programs for ${listed(state.server?.systems ?? [])}, with the files they need. The first build takes a few minutes.`,
      }),
      serverPlace,
    );
    serverFields.hidden = state.server === null;
    const minify = h('input', {
      class: 'build-switch',
      attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Minify' },
    });
    minify.checked = state.minify;
    const minifyField = h(
      'section',
      {},
      h('label', { class: 'build-heading' }, icon('sparkle'), h('h3', { text: 'Minify' }), minify),
      h('p', {
        text: 'Makes all files as small as they get, without comments. The game runs just as fast. Turn it off to read the code of a build.',
      }),
    );
    const packageSteps = this.context.steps().map((step) => {
      const destination = this.context.stepDestinations()[step.key] ?? '';
      const choose = async (current: string): Promise<string | null> => {
        try {
          return await this.bridge.chooseDestination('step', current);
        } catch (error) {
          showIssue(reasonOf(error));
          return null;
        }
      };
      return new StepSection(step, state.steps[step.key], destination, choose, () => refresh());
    });
    const unsaved = h('p', {
      text: 'The open scene has unsaved changes. Building saves it first.',
    });
    const issueText = h('p', { attrs: { role: 'alert' } });
    const issue = h('div', { class: 'build-issue' }, icon('warning'), issueText);
    const showIssue = (text: string): void => {
      issueText.textContent = text;
      issue.hidden = text === '';
    };
    showIssue('');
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
    const results = h('div', { class: 'build-results' });
    /**
     * A line about something that was built, with a button that shows it.
     * @param path Null if it is part of the game.
     */
    const addResult = (
      what: string,
      title: string,
      details: string,
      path: string | null,
      showText = 'Show in Folder',
    ): void => {
      const show = button(showText, () => {
        this.bridge.show(what).catch((error: unknown) => showIssue(reasonOf(error)));
      });
      const text = h(
        'div',
        {},
        h('strong', { text: title }),
        h('span', { text: details }),
        h('p', { text: path ?? 'Part of the game.' }),
      );
      const result = h('div', { class: 'build-result' }, icon('check'), text);
      if (path !== null) result.append(show);
      results.append(result);
    };
    const build = h('button', { attrs: { type: 'submit' } });
    const cancel = button('Cancel', () => {
      cancel.disabled = true;
      status.textContent = 'Stopping…';
      stopProgress();
      this.bridge.cancel().catch((error: unknown) => showIssue(reasonOf(error)));
    });
    cancel.hidden = true;
    let stopProgress = (): void => undefined;
    const showProgress = ({ title, message, part, canCancel }: BuildProgress): void => {
      const done = part === null ? '' : ` ${Math.floor(part * 100)}%`;
      status.textContent = `${title}${message ? `: ${message}` : '…'}${done}`;
      dialog.toggleAttribute('data-has-part', part !== null);
      dialog.style.setProperty('--build-part', String(part ?? 0));
      cancel.disabled = !canCancel;
    };
    const page = h(
      'div',
      { class: 'build-page' },
      h(
        'section',
        { class: 'build-version' },
        h(
          'div',
          { class: 'build-heading' },
          icon('tag'),
          h('h3', { text: 'Version' }),
          steps,
          version,
        ),
        versionNote,
      ),
      h(
        'section',
        {},
        h(
          'div',
          { class: 'build-heading' },
          icon('scene'),
          h('h3', { text: 'Scenes' }),
          sceneCount,
        ),
        list,
        startField,
      ),
      h(
        'section',
        {},
        h(
          'div',
          { class: 'build-heading' },
          icon('globalSpace'),
          h('h3', { text: 'Web build' }),
          formats,
        ),
        h('p', {
          text: 'Has only the assets that the game uses. It runs from a web server, not from a file on disk.',
        }),
        destinationField(destination, choose),
      ),
      serverFields,
      ...packageSteps.map(({ element }) => element),
      minifyField,
    );
    // Not in the page, so it is in view however far that is scrolled.
    const outcome = h('div', { class: 'build-outcome' }, issue, results, unused);

    const included = (): string[] => scenes.filter((scene) => !excluded.has(scene));
    const refresh = (): void => {
      const chosen = included();
      if (startScene === null || !chosen.includes(startScene)) startScene = chosen[0] ?? null;
      start.replaceChildren(
        ...chosen.map((scene) => h('option', { text: sceneName(scene), attrs: { value: scene } })),
      );
      start.value = startScene ?? '';
      startField.hidden = scenes.length === 0;
      sceneCount.textContent = scenes.length === 0 ? '' : `${chosen.length} of ${scenes.length}`;
      unsaved.hidden = this.isBuilding || !this.context.isDirty();
      build.textContent = this.context.isDirty() ? 'Save and Build' : 'Build';
      const isMissing = scenes.length > 0 && chosen.length === 0;
      serverPlace.hidden = !withServer.checked;
      const hasNoPlace =
        destination.value.trim() === '' ||
        (withServer.checked && serverDestination.value.trim() === '') ||
        packageSteps.some((step) => !step.isReady);
      const isValid = isVersion(version.value.trim());
      version.setAttribute('aria-invalid', String(!isValid));
      if (!isValid) versionNote.textContent = 'Write three numbers, such as 1.4.0.';
      else if (history.versions.includes(version.value.trim())) {
        versionNote.textContent = 'This version is built already. Building it again replaces it.';
      } else {
        versionNote.textContent = lastVersion
          ? `The last build is ${lastVersion}. Each build is kept in History.`
          : 'Goes up with each build. All builds are kept in History.';
      }
      build.disabled = this.isBuilding || isMissing || hasNoPlace || !isValid;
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
      history.element.inert = isBusy;
      cancel.hidden = !isBusy;
      cancel.disabled = false;
      dialog.removeAttribute('data-has-part');
      dialog.setAttribute('aria-busy', String(isBusy));
      refresh();
    };
    const chooseDestination = async (kind: keyof BuildDestinations): Promise<void> => {
      try {
        const path = await this.bridge.chooseDestination(kind, destinations[kind]);
        if (path === null) return;
        destinations[kind] = path;
        destination.value = destinations[format];
        serverDestination.value = destinations.server;
        refresh();
      } catch (error) {
        showIssue(reasonOf(error));
      }
    };

    const run = async (): Promise<void> => {
      const chosenVersion = version.value.trim();
      const overwrite = history.versions.includes(chosenVersion);
      if (overwrite) {
        const isSure = await askToConfirm(
          dialog,
          `Replace build ${chosenVersion}?`,
          `There is a build ${chosenVersion} already. Once the new one is finished, the old one is deleted for good.`,
          'Replace',
        );
        if (!isSure) return;
      }
      showIssue('');
      results.replaceChildren();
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
        const options: BuildOptions = {
          version: chosenVersion,
          overwrite,
          scenes: included(),
          startScene,
          format,
          destination: destinations[format],
          server: withServer.checked ? { destination: destinations.server } : null,
          minify: minify.checked,
          steps: packageSteps.map(({ choice }) => choice),
        };
        status.textContent = options.server ? 'Building the game and its server…' : 'Building…';
        // Kept empty while it is the default, so that the name of the project can still change it.
        const chosen = (key: keyof BuildDestinations): string =>
          destinations[key] === state.destinations[key] ? '' : destinations[key];
        const stepDestinations = {
          ...this.context.stepDestinations(),
          ...Object.fromEntries(packageSteps.map((step) => [step.key, step.ownDestination])),
        };
        this.context.remember(
          { folder: chosen('folder'), zip: chosen('zip'), server: chosen('server') },
          Object.fromEntries(Object.entries(stepDestinations).filter(([, path]) => path !== '')),
        );
        stopProgress = this.bridge.onProgress(showProgress);
        const result = await this.bridge.run(options);
        if (!result) {
          status.textContent = 'Cancelled. The last build is as it was.';
          return;
        }
        const count = (files: number): string => (files === 1 ? '1 file' : `${files} files`);
        const { server } = result;
        status.textContent = `Built version ${chosenVersion}.`;
        lastVersion = chosenVersion;
        // Every build is a small step unless the user says otherwise.
        stepInputs[0]!.checked = true;
        history.add(result.stored);
        const sizeOf = (part: { files: number; bytes: number }): string =>
          `${count(part.files)}, ${formatSize(part.bytes)}`;
        addResult('game', 'Game', sizeOf(result), result.path);
        if (server) {
          const details = `For ${listed(server.systems)}, ${formatSize(server.bytes)}`;
          addResult('server', 'Server', details, server.path, 'Show Server');
        }
        for (const step of result.steps) {
          if (step.files === 0) continue;
          const size = step.details ? `${step.details}, ${formatSize(step.bytes)}` : sizeOf(step);
          addResult(step.key, step.title, size, step.path);
        }
        const problems = [
          ...(server?.missing ?? []),
          ...result.steps.flatMap(({ title, warnings }) => warnings.map((w) => `${title}: ${w}`)),
        ];
        showIssue(problems.join('\n'));
        const { files, bytes } = result.unused;
        unused.hidden = files.length === 0;
        unused.open = false;
        unusedTitle.textContent = `Left out ${count(files.length)} that the game does not use (${formatSize(bytes)})`;
        unusedList.replaceChildren(...files.map((path) => h('li', { text: path })));
        if (!dialog.isConnected) {
          const built = `Built ${chosenVersion} with ${count(result.files)} (${formatSize(result.bytes)}) into ${result.path}`;
          this.notify(server ? `${built}, and the server into ${server.path}` : built);
          for (const problem of problems) this.notify(problem);
        }
      } catch (error) {
        status.textContent = '';
        showIssue(reasonOf(error));
        if (!dialog.isConnected) this.notify(`Could not build the game: ${reasonOf(error)}`);
      } finally {
        stopProgress();
        setBusy(false);
        // Closed meanwhile, so the next one reads the project again.
        if (!dialog.isConnected) this.dialog = null;
      }
    };

    const buildStatus = h('div', { class: 'build-status' }, status, unsaved);
    const tabs = [button('New Build', () => showTab(0)), button('History', () => showTab(1))];
    const showTab = (index: number): void => {
      tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
      const isHistory = index === 1;
      if (isHistory) history.render();
      history.element.hidden = !isHistory;
      for (const element of [page, outcome, build]) element.hidden = isHistory;
    };
    const form = h(
      'form',
      {},
      h(
        'header',
        { class: 'build-header' },
        h('h2', { text: 'Build Game' }),
        h('div', { class: 'build-tabs' }, ...tabs),
      ),
      page,
      outcome,
      history.element,
      h(
        'footer',
        {},
        buildStatus,
        button('Close', () => dialog.close()),
        cancel,
        build,
      ),
    );
    const dialog = h(
      'dialog',
      { class: 'game-settings build-dialog', attrs: { 'aria-label': 'Build Game' } },
      form,
    );

    steps.addEventListener('change', refreshVersion);
    version.addEventListener('input', () => {
      for (const input of stepInputs) input.checked = false;
      refresh();
    });
    start.addEventListener('change', () => (startScene = start.value));
    formats.addEventListener('change', (event) => {
      format = (event.target as HTMLInputElement).value as BuildFormat;
      destination.value = destinations[format];
      refresh();
    });
    destination.addEventListener('input', () => {
      destinations[format] = destination.value;
      refresh();
    });
    withServer.addEventListener('change', refresh);
    serverDestination.addEventListener('input', () => {
      destinations.server = serverDestination.value;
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
    refreshVersion();
    showTab(0);
    return dialog;
  }
}

/** Scenes are in `public`, so that goes without saying. */
function sceneName(path: string): string {
  return path.replace(/^public\//, '').replace(/\.scene\.json$/, '');
}
