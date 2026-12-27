import type { Entity } from 'playcanvas';
import { assetUrl, editorFileUrl } from '../../../shared/asset-url';
import { writeMeshFile } from '../../../shared/models/mesh-file';
import type { ProjectFilesBridge } from '../../../shared/ipc';
import type { CodePosition } from '../../../shared/problems';
import {
  EASEL_API,
  whyNotAllowed,
  type PackageEditorCode,
  type PackageUse,
} from '../../../shared/packages';
import { isTaken, parseShortcut, type Shortcut } from '../../../shared/shortcuts';
import type { Editor } from '../core/editor';
import { cleanPath, requireObject } from '../core/scene-edits';
import { isPanelId, type EaselPanelId } from '../ui/dock-tree';
import { h } from '../ui/dom';
import type { Layout } from '../ui/layout';
import type { SceneSidebar } from '../ui/scene-sidebar';
import type { SceneTools } from '../ui/scene-tools';
import type { Toolbar } from '../ui/toolbar';
import type { UserSettingsStore } from '../ui/user-settings';
import type { Viewport } from '../viewport/viewport';
import type { PackageAi } from './ai';
import type { PackageBuild } from './build';
import type { PackageCommands } from './commands';
import { createConsoles, type PackageConsoles } from './consoles';
import type {
  Added,
  Assets,
  Command,
  Commands,
  Easel,
  Files,
  Packages,
  PanelName,
  SceneView,
  Storage,
  ToolOptions,
  Views,
} from './editor-api';
import type { InspectorSections } from './inspector-sections';
import type { LinkedPackages } from './linked-packages';
import type { PackageScope } from './package-scope';
import type { PackagePlay } from './play';
import { createPrograms, plainly, type ProgramUpdates } from './programs';
import { askQuestion, showMessage } from './question';
import { createSceneAccess } from './scene-access';
import { createUi, pictureOf } from './ui-kit';

/** The parts of the editor that packages can use. */
export interface EditorParts {
  editor: Editor;
  layout: Pick<
    Layout,
    'panelElement' | 'addPackagePanel' | 'removePackagePanel' | 'show' | 'isActive'
  >;
  /** Null if the Scene view could not start. */
  viewport: Pick<Viewport, 'packages' | 'application' | 'camera' | 'entityFor'> | null;
  sidebar: Pick<SceneSidebar, 'addSection'>;
  tools: Pick<SceneTools, 'add'>;
  commands: Pick<PackageCommands, 'add' | 'update'>;
  /** Runs one of them, or tells the user that it cannot be used now. */
  runCommand(id: string): void;
  toolbar: Pick<Toolbar, 'addButton' | 'addPlayOption'>;
  inspector: Pick<InspectorSections, 'add'>;
  settings: Pick<UserSettingsStore, 'current' | 'update' | 'sceneKey'>;
  packages: LinkedPackages;
  programs: ProgramUpdates;
  consoles: PackageConsoles;
  play: PackagePlay;
  build: PackageBuild;
  ai: PackageAi;
  /** Undefined outside of the desktop app. */
  projectFiles: ProjectFilesBridge | undefined;
  /** Writes a file below `public`. Rejects with a message for the user. */
  writeAsset(path: string, contents: string | Uint8Array): Promise<void>;
  /** Shows a place of the project in the code editor. */
  openCode: (place: CodePosition) => void;
  notify: (message: string) => void;
}

/** What is known about the package that gets an API. */
export interface RunningPackage {
  name: string;
  title: string;
  /** From `package.json`. */
  version: string;
  /** Changes when the files of its editor code do. */
  codeVersion: string;
  /** The version of the API that it needs, if it says so. */
  api?: number;
  /** Its folder on this computer. */
  folder: string;
  /** What the user lets it do. */
  editor: PackageEditorCode;
}

const MESH_FILE = /([^/]+)\.mesh\.glb$/;

/** Makes what a package gets to extend the editor with. Everything it adds is in its scope. */
export function createEasel(
  { name, title, version, codeVersion, api, folder, editor: code }: RunningPackage,
  scope: PackageScope,
  parts: EditorParts,
): Easel {
  const { editor, layout, viewport, notify } = parts;
  const taken = new Set<string>();
  const check = (use: PackageUse): void => {
    const problem = whyNotAllowed(title, code, use);
    if (problem !== null) throw new Error(problem);
  };

  /** Adds something under an id that nothing else of its kind has in this package. */
  const add = (kind: string, id: string, cleanup: (id: string) => () => void): Added => {
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) {
      throw new Error(
        `${JSON.stringify(id)} is no id for a ${kind}: use letters, digits, - and _.`,
      );
    }
    const key = `${kind}:${id}`;
    if (taken.has(key)) throw new Error(`There already is a ${kind} with the id "${id}".`);
    const remove = cleanup(`${name}/${id}`);
    taken.add(key);
    return scope.add(() => {
      taken.delete(key);
      remove();
    });
  };

  const readShortcut = (text = ''): { shortcut: string; keys: Shortcut | null } => {
    const keys = text ? parseShortcut(text) : null;
    if (!keys || !isTaken(keys)) return { shortcut: text, keys };
    console.warn(`${title}: ${text} does nothing, because it is a shortcut of Easel.`);
    return { shortcut: '', keys: null };
  };

  const panelOf = (panel: PanelName): EaselPanelId => {
    if (isPanelId(panel) && !panel.startsWith('package:')) return panel;
    throw new Error(`Easel has no panel "${String(panel)}".`);
  };

  const views: Views = {
    add: (view) => {
      const { id, open = true, beside = 'inspector' } = view;
      const panel = `package:${name}/${id}` as const;
      const added = add('view', id, () => {
        const options = { title: view.title, beside: panelOf(beside), opens: open };
        const body = layout.addPackagePanel(panel, options);
        const content = scope.mount(body, (element) => view.mount(element));
        return () => {
          content.remove();
          layout.removePackagePanel(panel);
        };
      });
      return {
        remove: () => added.remove(),
        show: () => layout.show(panel),
        get isShown() {
          return layout.isActive(panel);
        },
      };
    },
    extend: (panel, strip) => {
      const place = strip.place ?? 'top';
      const element = h('div', { class: `package-strip ${place}` });
      const body = layout.panelElement(panelOf(panel)).querySelector(':scope > .panel-body')!;
      if (place === 'top') body.before(element);
      else body.after(element);
      const content = scope.mount(element, (inside) => strip.mount(inside));
      return scope.add(() => {
        content.remove();
        element.remove();
      });
    },
    element: (panel) => layout.panelElement(panelOf(panel)),
    show: (panel) => layout.show(panelOf(panel)),
    addStyle: (css) => {
      const style = h('style', { text: css, dataset: { package: name } });
      document.head.append(style);
      return scope.add(() => style.remove());
    },
  };

  const commands: Commands = {
    add: (command) => {
      const { menu = 'packages', forObjects = false, toolbar = false } = command;
      if (!['packages', 'file', 'create', 'play', 'none'].includes(menu)) {
        throw new Error(`There is no menu "${menu}" for commands.`);
      }
      const state: Omit<Command, 'remove'> = {
        ...{ title: command.title, tip: command.tip ?? '' },
        ...{ isActive: false, isBusy: false, isHidden: false },
      };
      /** Only a command that says so is a switch. */
      let isSwitch = false;
      let update = (): void => undefined;
      const added = add('command', command.id, (id) => {
        const { shortcut, keys } = readShortcut(command.shortcut);
        const icon = (): SVGElement => pictureOf(command.icon ?? 'gameObject');
        const removeCommand = parts.commands.add({
          ...{ id, group: title, menu, forObjects, icon, shortcut, keys },
          get title() {
            return state.title;
          },
          get isHidden() {
            return state.isHidden;
          },
          isEnabled: () => scope.run(() => command.enabled?.() ?? true) ?? false,
          run: (parent) => void scope.run(() => command.run({ parent: parent?.id ?? null })),
        });
        const button = toolbar
          ? parts.toolbar.addButton(name, icon(), () => parts.runCommand(id))
          : null;
        const option =
          menu === 'play' ? parts.toolbar.addPlayOption(() => parts.runCommand(id)) : null;
        const show = (): void => {
          const { title, tip, isActive, isBusy, isHidden } = state;
          const text = shortcut ? `${title} (${shortcut})` : title;
          const looks = { isActive: isSwitch ? isActive : undefined, isBusy, isHidden };
          button?.update({ name: title, title: tip ? `${text}. ${tip}` : text, ...looks });
          option?.update({ name: title, title: tip || text, ...looks });
        };
        show();
        update = () => {
          show();
          parts.commands.update();
        };
        return () => {
          update = () => undefined;
          removeCommand();
          button?.remove();
          option?.remove();
        };
      });
      const change = <K extends keyof typeof state>(key: K, value: (typeof state)[K]): void => {
        if (state[key] === value && (key !== 'isActive' || isSwitch)) return;
        if (key === 'isActive') isSwitch = true;
        state[key] = value;
        update();
      };
      return {
        remove: () => added.remove(),
        get title() {
          return state.title;
        },
        set title(value) {
          change('title', String(value));
        },
        get tip() {
          return state.tip;
        },
        set tip(value) {
          change('tip', String(value));
        },
        get isActive() {
          return state.isActive;
        },
        set isActive(value) {
          change('isActive', value === true);
        },
        get isBusy() {
          return state.isBusy;
        },
        set isBusy(value) {
          change('isBusy', value === true);
        },
        get isHidden() {
          return state.isHidden;
        },
        set isHidden(value) {
          change('isHidden', value === true);
        },
      };
    },
  };

  const assets: Assets = {
    list: () => editor.library.files.map(({ path, size }) => ({ path, size })),
    read: async (path) => new Uint8Array(await (await load(path)).arrayBuffer()),
    readText: async (path) => (await load(path)).text(),
    write: (path, contents) => parts.writeAsset(cleanPath(path), contents),
    writeMesh: async (path, mesh) => {
      const file = cleanPath(path);
      const [, meshName] = MESH_FILE.exec(file) ?? [];
      if (meshName === undefined) throw new Error('The path of a mesh ends with .mesh.glb.');
      await parts.writeAsset(file, writeMeshFile(meshName, mesh));
    },
  };
  const load = async (path: string): Promise<Response> => {
    const file = cleanPath(path);
    const fileVersion = editor.library.fileVersion(file);
    const response = fileVersion === undefined ? null : await fetch(assetUrl(file, fileVersion));
    if (response?.ok) return response;
    throw new Error(`There is no file ${file} in public/, or it cannot be read.`);
  };

  /** Asks the main process for something with files of the project. */
  const withFiles = async <T>(call: (bridge: ProjectFilesBridge) => Promise<T>): Promise<T> => {
    check('files');
    if (!parts.projectFiles) throw new Error('Files of the project need the desktop app.');
    return plainly(call(parts.projectFiles));
  };
  const files: Files = {
    list: (inside = '', { deep = true } = {}) =>
      withFiles((bridge) => bridge.list(name, inside, deep)),
    read: (path) => withFiles((bridge) => bridge.read(name, path)),
    readText: async (path) => new TextDecoder().decode(await files.read(path)),
    write: (path, contents) => withFiles((bridge) => bridge.write(name, path, contents)),
    remove: (path) => withFiles((bridge) => bridge.remove(name, path)),
    install: ({ from, to = '', replace = false, package: source = name }) =>
      withFiles((bridge) => bridge.install(name, source, from, to, replace)),
    bundleScripts: (options) => withFiles((bridge) => bridge.bundleScripts(name, options)),
    onChange: (listener) => {
      check('files');
      return scope.add(parts.projectFiles?.onRead(() => scope.run(listener)) ?? (() => undefined));
    },
  };

  const packages: Packages = {
    linked: () => parts.packages.list(),
    onChange: (listener) => scope.add(parts.packages.onChange(() => scope.run(listener))),
    list: (other, folder = '') => withFiles((bridge) => bridge.listPackage(name, other, folder)),
    readText: async (other, path) =>
      new TextDecoder().decode(await withFiles((bridge) => bridge.readPackage(name, other, path))),
  };

  const storage: Storage = {
    get: <T>(key: string, fallback: T): T => {
      const values = parts.settings.current.packages[name] ?? {};
      return Object.hasOwn(values, key) ? (structuredClone(values[key]) as T) : fallback;
    },
    set: (key, value) => {
      const { packages } = parts.settings.current;
      const others = Object.entries(packages[name] ?? {}).filter(([other]) => other !== key);
      // Through JSON, so that it is now what it will be after a restart.
      const json = JSON.stringify(value) as string | undefined;
      const entry = json === undefined ? [] : [[key, JSON.parse(json) as unknown] as const];
      const values = Object.fromEntries([...others, ...entry]);
      parts.settings.update({ packages: { ...packages, [name]: values } });
    },
  };

  return {
    apiVersion: api === undefined ? 1 : EASEL_API,
    package: {
      ...{ name, title, version },
      url: (path) => editorFileUrl(name, path, codeVersion),
      file: (path) => `${folder.replaceAll('\\', '/')}/${path.replace(/^(?:\.?\/)+/, '')}`,
    },
    packages,
    views,
    sceneView: createSceneView(),
    scene: createSceneAccess(editor, scope, parts.settings),
    inspector: {
      addSection: (section) =>
        add('section', section.id, (id) => parts.inspector.add(id, scope, section)),
    },
    commands,
    assets,
    files,
    programs: createPrograms(name, scope, parts.programs, () => check('programs')),
    consoles: createConsoles(title, parts.consoles, layout, parts.openCode, add),
    play: parts.play.createPlay(title, scope),
    build: parts.build.createBuild(title, add, () => check('build')),
    ai: parts.ai.createAi(title, scope, add, () => check('ai')),
    ui: createUi(scope),
    storage,
    notify: (message) => notify(String(message)),
    alert: showMessage,
    confirm: askQuestion,
    onStop: (cleanup) => void scope.add(cleanup),
  };

  function createSceneView(): SceneView {
    const needView = (): NonNullable<typeof viewport> => {
      if (viewport) return viewport;
      throw new Error('This needs the Scene view, which could not start.');
    };
    let element: HTMLElement | null = null;
    let overlay: Entity | null = null;
    return {
      addSection: (section) => {
        let show = (): void => undefined;
        const added = add('sidebar section', section.id, (id) => {
          const place = parts.sidebar.addSection(id, {
            title: section.title,
            tab: section.tab || title,
            opens: section.open ?? true,
          });
          show = () => place.show();
          const content = scope.mount(place.body, (body) => section.mount(body));
          return () => {
            content.remove();
            place.remove();
          };
        });
        return { remove: () => added.remove(), show: () => show() };
      },
      addTool: (tool) => {
        const id = `${name}/${tool.id}`;
        const added = add('tool', tool.id, () => parts.tools.add(handlersOf(tool, id)));
        return {
          remove: () => added.remove(),
          get isActive() {
            return editor.packageTool === id;
          },
          activate: () => editor.setPackageTool(id),
          deactivate: () => {
            if (editor.packageTool === id) editor.setPackageTool(null);
          },
        };
      },
      addDrawing: (draw) => {
        if (!viewport) return scope.add(() => undefined);
        const added: Added = scope.add(
          viewport.packages.addDrawing(
            // It would fail again with every frame.
            (context) =>
              void scope.run(
                () => draw(context),
                () => added.remove(),
              ),
          ),
        );
        return added;
      },
      hit: (x, y, options) => viewport?.packages.hit(x, y, options) ?? null,
      toScreen: (point) => viewport?.packages.toScreen(point) ?? null,
      frame: (ids) => {
        const objects = ids.map((id) => requireObject(editor, id));
        if (objects.length > 0) editor.events.emit('frame-requested', objects);
      },
      get element() {
        if (element) return element;
        const own = h('div', { class: 'scene-overlay', dataset: { package: name } });
        needView().packages.element.append(own);
        scope.add(() => own.remove());
        return (element = own);
      },
      get overlay() {
        if (overlay) return overlay;
        const own = needView().packages.createOverlay(name);
        scope.add(() => own.destroy());
        return (overlay = own);
      },
      entityOf: (id) => viewport?.entityFor(requireObject(editor, id)) ?? null,
      get app() {
        return needView().application;
      },
      get camera() {
        return needView().camera;
      },
    };
  }

  /** What the Scene view calls. An error stops the tool, which may be in the middle of something. */
  function handlersOf(tool: ToolOptions, id: string): Parameters<SceneTools['add']>[0] {
    const run = <T>(action: () => T): T | undefined =>
      scope.run(action, () => {
        if (editor.packageTool === id) editor.setPackageTool(null);
      });
    return {
      id,
      title: tool.title,
      icon: pictureOf(tool.icon ?? 'gameObject'),
      hint: tool.hint ?? '',
      ...readShortcut(tool.shortcut),
      cursor: tool.cursor ?? 'crosshair',
      activate: () => run(() => tool.activate?.()),
      deactivate: () => scope.run(() => tool.deactivate?.()),
      pointerDown: (pointer) => run(() => tool.pointerDown?.(pointer)),
      pointerMove: (pointer) => run(() => tool.pointerMove?.(pointer)),
      pointerUp: (pointer) => run(() => tool.pointerUp?.(pointer)),
      cancel: () => run(() => tool.cancel?.()),
      keyDown: (event) => run(() => tool.keyDown?.(event)) === true,
      wheel: (steps, pointer) => run(() => tool.wheel?.(steps, pointer)) === true,
      draw: (draw) => run(() => tool.draw?.(draw)),
    };
  }
}
