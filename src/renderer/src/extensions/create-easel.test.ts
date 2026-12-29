// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackageCommand, ProjectFilesBridge } from '../../../shared/ipc';
import type { LocalPackage, PackageEditorCode } from '../../../shared/packages';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { Editor } from '../core/editor';
import { InspectorPanel } from '../ui/inspector-panel';
import { createLayout, type Layout } from '../ui/layout';
import { h } from '../ui/dom';
import { SceneSidebar } from '../ui/scene-sidebar';
import { SceneTools, type SceneTool } from '../ui/scene-tools';
import { Toolbar } from '../ui/toolbar';
import { UserSettingsStore } from '../ui/user-settings';
import { PackageAi } from './ai';
import { PackageBuild } from './build';
import { PackageCommands } from './commands';
import { PackageConsoles } from './consoles';
import { createEasel } from './create-easel';
import type { Easel, Program, ToolPointer } from './editor-api';
import { InspectorSections } from './inspector-sections';
import { LinkedPackages } from './linked-packages';
import { PackageScope } from './package-scope';
import { PackagePlay } from './play';
import { ProgramUpdates } from './programs';

const CUBE = { type: 'mesh-renderer', mesh: 'builtin:cube' };

describe('the easel API', () => {
  let editor: Editor;
  let layout: Layout;
  let scope: PackageScope;
  let easel: Easel;
  let tool: SceneTool | null;
  let settings: UserSettingsStore;
  let commands: PackageCommands;
  let shown: PackageCommand[];
  let toolbar: Toolbar;
  let inspector: HTMLElement;
  let consoles: PackageConsoles;
  const report = vi.fn();
  const onProblems = vi.fn();
  const onPlay = vi.fn();
  const openCode = vi.fn();
  const writeAsset = vi.fn<(path: string, contents: string | Uint8Array) => Promise<void>>();
  let code: PackageEditorCode;
  let packages: LinkedPackages;
  const read = new Set<() => void>();
  const projectFiles = {
    list: vi.fn(() => Promise.resolve([{ path: 'art/bake.json', size: 2 }])),
    read: vi.fn(() => Promise.resolve(new TextEncoder().encode('Grün'))),
    write: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve()),
    listPackage: vi.fn(() => Promise.resolve([{ path: 'server/a.rs', size: 2 }])),
    readPackage: vi.fn(() => Promise.resolve(new TextEncoder().encode('fn'))),
    install: vi.fn<ProjectFilesBridge['install']>(),
    bundleScripts: vi.fn<ProjectFilesBridge['bundleScripts']>(),
    onRead: vi.fn((listener: () => void) => {
      read.add(listener);
      return () => void read.delete(listener);
    }),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    document.head.replaceChildren();
    const root = h('div');
    document.body.replaceChildren(root);
    editor = new Editor();
    layout = createLayout(root);
    settings = new UserSettingsStore(() => undefined);
    settings.load({ path: '/games/rocket', name: 'Rocket' }, undefined);
    const sections = new InspectorSections();
    inspector = new InspectorPanel(editor, undefined, undefined, sections).element;
    commands = new PackageCommands((next) => (shown = next));
    toolbar = new Toolbar(() => undefined);
    const tools = new SceneTools(layout.sceneView, editor, (next) => (tool = next));
    scope = new PackageScope('maps', report);
    code = { version: 'a', allowed: true };
    const about = {
      ...{ name: 'maps', title: 'Map Prototyper', version: '1.2.0', codeVersion: 'a' },
      ...{ folder: 'D:\\maps', editor: code },
    };
    easel = createEasel(about, scope, {
      editor,
      layout,
      viewport: null,
      sidebar: new SceneSidebar(layout.sceneView, editor, () => undefined),
      tools,
      commands,
      runCommand: (id) => void commands.run(id),
      toolbar,
      inspector: sections,
      settings,
      packages: (packages = new LinkedPackages()),
      programs: new ProgramUpdates(undefined),
      consoles: (consoles = new PackageConsoles(onProblems, onPlay)),
      play: new PackagePlay(onPlay),
      build: new PackageBuild(undefined),
      ai: new PackageAi(() => undefined),
      projectFiles,
      writeAsset,
      openCode,
      notify: vi.fn(),
    });
  });

  it('tells about the package and gives addresses for its files', () => {
    expect(easel.apiVersion).toBe(1); // it does not say which it needs
    expect(easel.package).toMatchObject({
      name: 'maps',
      title: 'Map Prototyper',
      version: '1.2.0',
    });
    expect(easel.package.url('editor/a b.png')).toBe(
      'easel-asset://editor/maps/editor/a%20b.png?v=a',
    );
    expect(easel.package.file('./tools/cut.mjs')).toBe('D:/maps/tools/cut.mjs');
  });

  it('needs to list that it gives the AI tools', () => {
    const tool = { name: 'cut', title: 'Cut', description: 'Cuts a wall.', run: () => undefined };
    expect(() => easel.ai.addTool(tool)).toThrow('has to list "ai" in "easel.uses"');
    Object.assign(code, { uses: ['ai'], can: ['ai'] });
    easel.ai.addTool(tool);
    expect(() => easel.ai.addTool(tool)).toThrow('There already is a tool for the AI');
  });

  it('needs to list what it does outside of the window', async () => {
    await expect(easel.programs.find('node')).rejects.toThrow(
      'Map Prototyper has to list "programs" in "easel.uses" of its package.json',
    );
  });

  it('adds steps to builds only if the user allows it', () => {
    code.uses = ['build'];
    const add = () => easel.build.addStep({ id: 'list', title: 'List', run: () => undefined });
    expect(add).toThrow('Map Prototyper is not allowed to');
    code.can = ['build'];
    add();
    expect(add).toThrow('There already is a step of the build with the id "list".');
  });

  it('uses files of the project if the user allows it', async () => {
    code.uses = ['files'];
    await expect(easel.files.list()).rejects.toThrow('Map Prototyper is not allowed to');
    expect(projectFiles.list).not.toHaveBeenCalled();

    code.can = ['files'];
    expect(await easel.files.list()).toEqual([{ path: 'art/bake.json', size: 2 }]);
    expect(projectFiles.list).toHaveBeenLastCalledWith('maps', '', true);
    await easel.files.list('art', { deep: false });
    expect(projectFiles.list).toHaveBeenLastCalledWith('maps', 'art', false);
    expect(await easel.files.readText('art/bake.json')).toBe('Grün');
    await easel.files.write('art/bake.json', '{}');
    expect(projectFiles.write).toHaveBeenLastCalledWith('maps', 'art/bake.json', '{}');
    await easel.files.remove('art');
    expect(projectFiles.remove).toHaveBeenLastCalledWith('maps', 'art');

    const result = { added: ['bake.json'], updated: [], kept: [] };
    projectFiles.install.mockResolvedValueOnce(result);
    expect(await easel.files.install({ from: 'template' })).toEqual(result);
    expect(projectFiles.install).toHaveBeenLastCalledWith('maps', 'maps', 'template', '', false);
    projectFiles.install.mockRejectedValueOnce(
      new Error("Error invoking remote method 'x': Error: a.js could not be written."),
    );
    const again = easel.files.install({ from: 'template', replace: true });
    await expect(again).rejects.toThrow(/^a\.js could not/);
    expect(projectFiles.install).toHaveBeenLastCalledWith('maps', 'maps', 'template', '', true);

    const bundle = { code: 'start();', map: '{}', file: 'C:/maps.js', scripts: [] };
    projectFiles.bundleScripts.mockResolvedValueOnce(bundle);
    const options = { entry: 'bots/start.js', extends: 'Bot' };
    expect(await easel.files.bundleScripts(options)).toEqual(bundle);
    expect(projectFiles.bundleScripts).toHaveBeenLastCalledWith('maps', options);
  });

  it('knows the packages of the project, and uses their files', async () => {
    const changed = vi.fn();
    easel.packages.onChange(changed);
    const maps: LocalPackage = {
      ...{ name: 'maps', folder: 'D:\\maps', linked: true, available: true },
    };
    const doors = {
      ...{ name: 'doors', folder: null, linked: true, available: false },
      info: { title: 'Doors', version: '1.1.0' },
      needs: [{ name: 'maps', version: '1.0.0', optional: true as const }],
      editor: { version: '', noCode: true as const, allowed: true },
    };
    const links: LocalPackage[] = [
      { ...doors, editor: { ...doors.editor, uses: ['programs' as const, 'ai' as const] } },
      { ...maps, name: 'other', linked: false },
      maps,
    ];
    packages.update(links);
    packages.update(structuredClone(links));
    expect(changed).toHaveBeenCalledOnce();
    // Those that others need first.
    expect(easel.packages.linked()).toEqual([
      {
        ...{ name: 'maps', title: 'maps', version: '', folder: 'D:/maps' },
        ...{ needs: [], can: [], wants: [], components: [] },
      },
      {
        ...{ name: 'doors', title: 'Doors', version: '1.1.0', folder: null },
        ...{ needs: ['maps'], can: [], wants: ['programs', 'ai'], components: [] },
      },
    ]);
    Object.assign(links[0]!.editor!, { can: ['programs'] });
    packages.update(links);
    expect(easel.packages.linked()[1]).toMatchObject({ can: ['programs'], wants: ['ai'] });

    await expect(easel.packages.list('doors')).rejects.toThrow('has to list "files"');
    Object.assign(code, { uses: ['files'], can: ['files'] });
    expect(await easel.packages.list('doors', 'server')).toEqual([
      { path: 'server/a.rs', size: 2 },
    ]);
    expect(projectFiles.listPackage).toHaveBeenLastCalledWith('maps', 'doors', 'server');
    expect(await easel.packages.readText('doors', 'server/a.rs')).toBe('fn');
    projectFiles.install.mockResolvedValueOnce({ added: [], updated: [], kept: [] });
    await easel.files.install({ package: 'doors', from: 'server', to: 'server' });
    expect(projectFiles.install).toHaveBeenLastCalledWith(
      ...(['maps', 'doors', 'server', 'server', false] as const),
    );
    scope.stop();
    packages.update([]);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('tells that files of the project may have changed', () => {
    const changed = vi.fn();
    code.uses = ['files'];
    expect(() => easel.files.onChange(changed)).toThrow('Map Prototyper is not allowed to');
    code.can = ['files'];
    easel.files.onChange(changed);
    for (const listener of read) listener();
    expect(changed).toHaveBeenCalledOnce();
    scope.stop();
    expect(read.size).toBe(0);
  });

  it('says something in a dialog', async () => {
    // jsdom has no dialogs.
    HTMLDialogElement.prototype.showModal = () => undefined;
    HTMLDialogElement.prototype.close = function (value) {
      this.returnValue = value ?? '';
      this.dispatchEvent(new Event('close'));
    };
    const said = easel.alert('Added', { detail: 'To the project.' });
    const dialog = document.querySelector('dialog')!;
    expect(dialog.textContent).toBe('AddedTo the project.OK');
    dialog.querySelector('button')!.click();
    await said;
    expect(document.querySelector('dialog')).toBeNull();
  });

  describe('consoles', () => {
    const panel = (): HTMLElement => document.querySelector('.output-panel')!;
    const text = (): string => panel().querySelector('.output-text')!.textContent;

    beforeEach(() => {
      vi.useFakeTimers();
      return () => vi.useRealTimers();
    });

    it('shows what is printed in a panel that opens when asked to', () => {
      const cuts = easel.consoles.add({ id: 'cuts', title: 'Cuts' });
      expect(document.querySelector('.output-panel')).toBeNull();
      expect(cuts.isShown).toBe(false);
      cuts.show();
      expect(cuts.isShown).toBe(true);

      cuts.write('Wall 1');
      cuts.print('No door', true);
      cuts.print('Done');
      vi.runAllTimers();
      expect(text()).toBe('Wall 1\nNo door\nDone\n');
      expect(panel().querySelector('.error')?.textContent).toBe('\nNo door\n');
      cuts.clear();
      expect(text()).toBe('');
      // Of very much, only the end stays.
      for (let i = 0; i < 9; i++) cuts.write(String(i).repeat(10_000), i === 4);
      vi.runAllTimers();
      expect(text()).toHaveLength(50_000);
      expect(text().startsWith('4')).toBe(true);
      cuts.write('9');
      vi.runAllTimers();
      expect([text().length, text().at(-1)]).toEqual([50_000, '9']);

      // A place in a script is a link, but not in what only looks like one. It goes with its text.
      cuts.write('\nNo saw (src/cut.ts:3:7), D:/x/src/cut.ts:1:1\n', true);
      vi.runAllTimers();
      const links = panel().querySelectorAll<HTMLElement>('.output-link');
      expect(Array.from(links, (link) => link.textContent)).toEqual(['src/cut.ts:3:7']);
      links[0]!.click();
      expect(openCode).toHaveBeenLastCalledWith({ path: 'src/cut.ts', line: 3, column: 7 });
      cuts.write('.'.repeat(50_000 - 25));
      vi.runAllTimers();
      expect(panel().querySelector('.output-link')).toBeNull();
      expect(text().length).toBeLessThanOrEqual(50_000);

      expect(() => easel.views.add({ id: 'cuts', title: '', mount: vi.fn() })).toThrow(
        'already is',
      );
      scope.stop();
      expect(document.querySelector('.output-panel')).toBeNull();
      cuts.print('Late');
      expect(report).not.toHaveBeenCalled();
      expect(onPlay).not.toHaveBeenCalled(); // it is not for games
    });

    it('tells what is wrong, also to games', () => {
      const cuts = easel.consoles.add({ id: 'cuts', title: 'Cuts', inPlay: true });
      cuts.show();
      const lines = new Set<(line: string, isError: boolean) => void>();
      const ends = new Set<() => void>();
      const to = <T>(all: Set<T>, one: T) => (all.add(one), { remove: () => all.delete(one) });
      const program = {
        problem: null as string | null,
        output: [{ text: 'Cutting\n', isError: false }],
        onOutput: (listener: (line: string, isError: boolean) => void) => to(lines, listener),
        onEnd: (listener: () => void) => to(ends, listener),
      };
      cuts.follow(program as unknown as Program);
      for (const print of lines) print('No saw\n', true);
      expect(onProblems).not.toHaveBeenCalled();
      program.problem = 'It ended with the code 1.';
      for (const end of ends) end();

      expect(consoles.problems).toEqual([
        { title: 'Map Prototyper', text: 'Cuts: It ended with the code 1.' },
      ]);
      expect(panel().querySelector('.output-problem')?.textContent).toBe(program.problem);
      expect(consoles.inPlay).toEqual([
        {
          ...{ key: 'maps/cuts', title: 'Cuts', problem: program.problem, status: null },
          empty: 'Nothing was printed yet.',
          output: [
            { text: 'Cutting\n', isError: false },
            { text: 'No saw\n', isError: true },
          ],
        },
      ]);
      cuts.problem = null;
      expect(consoles.problems).toEqual([]);
      Object.assign(cuts, { status: 'sawing', empty: 'No walls.', inPlay: false });
      expect(consoles.inPlay).toEqual([]);
      cuts.clear();
      cuts.inPlay = true;
      expect(consoles.inPlay).toMatchObject([{ status: 'sawing', empty: 'No walls.', output: [] }]);
      expect(panel().querySelector<HTMLElement>('.output-text')!.dataset['empty']).toBe(
        'No walls.',
      );
      cuts.problem = 'Dull';
      cuts.remove();
      expect([consoles.problems, consoles.inPlay, lines.size]).toEqual([[], [], 0]);
    });
  });

  describe('views', () => {
    it('adds a panel, strips and styles, which are all gone when the package stops', () => {
      const cleanup = vi.fn();
      const view = easel.views.add({
        id: 'list',
        title: 'Rooms',
        mount: (element) => {
          element.append('Kitchen');
          return cleanup;
        },
      });
      expect(view.isShown).toBe(true);
      expect(document.querySelector('.package-panel')?.textContent).toBe('Kitchen');
      easel.views.extend('hierarchy', { place: 'bottom', mount: (e) => e.append('3 rooms') });
      easel.views.extend('scene', { mount: (e) => e.append('Grid') });
      const strip = easel.views.element('hierarchy').querySelector('.package-strip')!;
      expect(strip.previousElementSibling?.className).toBe('panel-body');
      easel.views.addStyle('.rooms { color: red }');
      expect(document.head.textContent).toContain('.rooms');

      scope.stop();
      expect(cleanup).toHaveBeenCalledOnce();
      expect(document.querySelector('.package-panel')).toBeNull();
      expect(document.querySelector('.package-strip')).toBeNull();
      expect(document.head.textContent).toBe('');
      expect(report).not.toHaveBeenCalled();
    });

    it('refuses ids that are taken or cannot be remembered, and unknown panels', () => {
      const mount = (): void => undefined;
      easel.views.add({ id: 'list', title: 'Rooms', mount }).remove();
      easel.views.add({ id: 'list', title: 'Rooms', mount });
      expect(() => easel.views.add({ id: 'list', title: 'Rooms', mount })).toThrow('already is');
      expect(() => easel.views.add({ id: 'a b', title: 'Rooms', mount })).toThrow('is no id');
      expect(() => easel.views.element('rooms' as 'scene')).toThrow('Easel has no panel "rooms"');
    });
  });

  describe('the Scene view', () => {
    const pointer = {} as ToolPointer;

    it('adds sections to the sidebar', () => {
      const section = easel.sceneView.addSection({
        id: 'blocks',
        title: 'Blocks',
        open: false,
        mount: (element) => element.append('Size'),
      });
      const element = document.querySelector('.scene-sidebar .component')!;
      expect(element.textContent).toContain('Size');
      expect(element.classList.contains('collapsed')).toBe(true);
      // Its tab has the title of the package, unless it names another.
      const tabs = (): (string | null)[] =>
        [...document.querySelectorAll('.scene-sidebar-tab')].map((tab) => tab.textContent);
      expect(tabs()).toEqual([easel.package.title]);
      easel.sceneView
        .addSection({ id: 'cuts', title: 'Cuts', tab: 'Cut', mount: () => undefined })
        .remove();
      expect(tabs()).toEqual([easel.package.title]);
      // It is about the scene, unless it says that it is for UI.
      const sidebar = document.querySelector<HTMLElement>('.scene-sidebar')!;
      editor.setUiView(true);
      expect(sidebar.hidden).toBe(true);
      const themes = easel.sceneView.addSection({
        ...{ id: 'themes', title: 'Themes', view: 'ui' },
        mount: () => undefined,
      });
      expect(sidebar.hidden).toBe(false);
      themes.remove();
      section.remove();
      expect(document.querySelector('.scene-sidebar .component')).toBeNull();
    });

    it('runs a tool, and stops it when it fails', () => {
      const deactivate = vi.fn();
      const block = easel.sceneView.addTool({
        id: 'block',
        title: 'Block',
        shortcut: 'Shift+B',
        deactivate,
        keyDown: () => true,
        wheel: (steps) => steps > 0,
        pointerDown: () => {
          throw new Error('No ground');
        },
      });
      block.activate();
      expect(block.isActive).toBe(true);
      expect(tool?.keyDown(new KeyboardEvent('keydown'))).toBe(true);
      expect([tool?.wheel(1, pointer), tool?.wheel(-1, pointer)]).toEqual([true, false]);
      tool?.pointerMove(pointer);
      tool?.pointerDown(pointer);
      expect(report).toHaveBeenCalledWith(new Error('No ground'));
      expect(block.isActive).toBe(false);
      expect(deactivate).toHaveBeenCalledOnce();
      expect(tool).toBeNull();
    });

    it('leaves the shortcuts of Easel to Easel', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      easel.sceneView.addTool({ id: 'block', title: 'Block', shortcut: 'W' });
      expect(document.querySelector<HTMLElement>('.scene-tool')!.title).toBe('Block');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('W does nothing'));
      warn.mockRestore();
      const other = { id: 'cut', title: 'Cut', shortcut: 'Space+B' };
      expect(() => easel.sceneView.addTool(other)).toThrow('is not a shortcut');
    });

    it('says so when there is no Scene view', () => {
      expect(easel.sceneView.hit(1, 1)).toBeNull();
      expect(() => easel.sceneView.overlay).toThrow('could not start');
    });
  });

  describe('the scene', () => {
    it('creates, describes and changes objects, each as a step to undo', () => {
      const [wall] = easel.scene.create([
        { name: 'Wall', position: [1, 0, 0], components: [CUBE], children: [{ name: 'Door' }] },
      ]);
      const object = easel.scene.get(wall!)!;
      expect(object).toMatchObject({ name: 'Wall', parent: null, position: [1, 0, 0] });
      expect(object.components).toHaveLength(1);
      expect(object.components[0]).toMatchObject(CUBE);
      expect(easel.scene.get(object.children[0]!)).toMatchObject({ name: 'Door', parent: wall });
      expect(easel.scene.objects().map(({ name }) => name)).toEqual(['Wall', 'Door']);
      easel.scene.update([{ id: wall!, scale: [1, 2, 3] }]);
      expect(easel.scene.get(wall!)!.scale).toEqual([1, 2, 3]);
      easel.scene.update([{ id: wall!, static: true }]);
      expect(easel.scene.objects().map((o) => o.static)).toEqual([true, true]);
      editor.undo();
      editor.undo();
      expect(easel.scene.get(wall!)!.scale).toEqual([1, 1, 1]);
      editor.undo();
      expect(easel.scene.objects()).toEqual([]);
      expect(easel.scene.get(wall!)).toBeNull();
    });

    it('tells which file is open, but not where it is on this computer', () => {
      expect(easel.scene.path).toBeNull();
      const contents = editor.serialize();
      const seen: (string | null)[] = [];
      easel.scene.on('opened', () => seen.push(easel.scene.path));
      editor.openScene(contents, '\\Games\\Rocket\\public\\scenes\\Main.scene.json');
      editor.openScene(contents, '/games/rocket/drafts/A.scene.json');
      editor.openScene(contents, '/home/me/public/B.scene.json');
      expect(seen).toEqual(['scenes/Main.scene.json', null, null]);

      editor.markSaved('/games/rocket/public/C.scene.json');
      expect(easel.scene.path).toBe('C.scene.json');
      const [wall] = easel.scene.create([{ name: 'Wall' }]);
      const prefab = editor.prefabs.create(editor.scene.findById(wall!)!, 'prefabs');
      editor.openPrefab(prefab);
      expect(easel.scene.path).toBe('prefabs/Wall.prefab.json');
      expect(seen.at(-1)).toBe('prefabs/Wall.prefab.json');
      editor.closePrefab();
      expect(easel.scene.path).toBe('C.scene.json');
    });

    it('hands out copies', () => {
      const [wall] = easel.scene.create([{ components: [CUBE] }]);
      const copy = easel.scene.get(wall!)!;
      copy.position[0] = 5;
      copy.components[0]!['mesh'] = 'builtin:sphere';
      const object = editor.scene.findById(wall!)!;
      expect(object.transform.position).toEqual([0, 0, 0]);
      expect(object.getComponent(MeshRendererComponent)!.mesh).toBe('builtin:cube');
    });

    it('makes several changes one step, and none of them if one fails', () => {
      easel.scene.step('Build Room', () => {
        const [room] = easel.scene.create([{ name: 'Room' }]);
        easel.scene.create([{ name: 'Wall' }], room);
      });
      expect(editor.history.undoLabel).toBe('Build Room');
      editor.undo();
      expect(editor.scene.size).toBe(0);
      const fail = (): void => {
        easel.scene.create([{ name: 'Room' }]);
        easel.scene.update([{ id: 'nothing' }]);
      };
      expect(() => easel.scene.step('Build Room', fail)).toThrow('There is no object "nothing"');
      expect(editor.scene.size).toBe(0);
    });

    it('takes a step back that is cancelled, or not over when the package stops', () => {
      const step = easel.scene.beginStep('Drag');
      easel.scene.create([{ name: 'Wall' }]);
      step.cancel();
      expect(editor.scene.size).toBe(0);
      easel.scene.beginStep('Drag');
      easel.scene.create([{ name: 'Wall' }]);
      scope.stop();
      expect(editor.scene.size).toBe(0);
      expect(editor.history.isInEdit).toBe(false);
    });

    it('goes between the space of an object and the world', () => {
      const [wall] = easel.scene.create([{ position: [1, 2, 3], scale: [2, 2, 2] }]);
      expect(easel.scene.toWorld(wall!, [1, 0, 0])).toEqual([3, 2, 3]);
      expect(easel.scene.toLocal(wall!, [3, 2, 3])).toEqual([1, 0, 0]);
    });

    it('tells once about changes that are made in one go, also in another scene', async () => {
      const [changed, selected, opened] = [vi.fn(), vi.fn(), vi.fn()];
      easel.scene.on('changed', changed);
      easel.scene.on('selected', selected);
      const added = easel.scene.on('opened', opened);
      easel.scene.select(easel.scene.create([{ name: 'A' }, { name: 'B' }]));
      expect(easel.scene.selection).toHaveLength(2);
      await Promise.resolve();
      expect(changed).toHaveBeenCalledOnce();
      expect(selected).toHaveBeenCalled();
      editor.newScene();
      await Promise.resolve();
      expect(opened).toHaveBeenCalledOnce();
      changed.mockClear();
      easel.scene.create([{ name: 'C' }]);
      await Promise.resolve();
      expect(changed).toHaveBeenCalledOnce();
      added.remove();
      editor.newScene();
      expect(opened).toHaveBeenCalledOnce();
    });
  });

  describe('the Inspector', () => {
    it('shows a section for the objects it is about, and cleans up before the next', () => {
      const cleanup = vi.fn();
      const [wall, lamp] = easel.scene.create([{ name: 'Wall', tags: ['wall'] }, { name: 'Lamp' }]);
      easel.inspector.addSection({
        id: 'wall',
        title: 'Wall',
        when: ([object]) => object!.tags.includes('wall'),
        mount: (element, [object]) => {
          element.append(`About ${object!.name}`);
          return cleanup;
        },
      });
      const section = (): Element | null => inspector.querySelector('[data-section="maps/wall"]');
      easel.scene.select([wall!]);
      expect(section()?.textContent).toContain('About Wall');
      easel.scene.select([lamp!]);
      expect(section()).toBeNull();
      expect(cleanup).toHaveBeenCalledOnce();
      easel.scene.select([wall!]);
      scope.stop();
      expect(cleanup).toHaveBeenCalledTimes(2);
    });
  });

  describe('commands', () => {
    it('are in the menu, and run with their keys while they can be used', async () => {
      let isEnabled = true;
      const run = vi.fn();
      const command = { id: 'fill', title: 'Fill', shortcut: 'Ctrl+Alt+F', forObjects: true, run };
      const added = easel.commands.add({ ...command, enabled: () => isEnabled });
      await Promise.resolve();
      expect(shown).toEqual([
        {
          ...{ id: 'maps/fill', title: 'Fill', group: 'Map Prototyper', shortcut: 'Ctrl+Alt+F' },
          menu: 'packages',
        },
      ]);
      const press = (): boolean =>
        commands.handleShortcut(
          new KeyboardEvent('keydown', { code: 'KeyF', ctrlKey: true, altKey: true }),
        );
      expect(press()).toBe(true);
      expect(run).toHaveBeenCalledOnce();
      expect(commands.objectEntries()).toMatchObject([
        { separator: true },
        { label: 'Fill', disabled: false },
      ]);
      isEnabled = false;
      expect(press()).toBe(false);
      expect(commands.run('maps/fill')).toBe(false);
      added.remove();
      await Promise.resolve();
      expect(shown).toEqual([]);
      expect(commands.objectEntries()).toEqual([]);
    });

    it('can be in the File menu, the menu that creates objects and the toolbar', async () => {
      const run = vi.fn();
      easel.commands.add({ id: 'export', title: 'Export Map…', menu: 'file', run });
      const tower = editor.createEmpty();
      const added = easel.commands.add({
        ...{ id: 'room', title: 'Room', menu: 'create', shortcut: 'Alt+R', run },
        ...{ toolbar: true, icon: 'mesh' },
      });
      await Promise.resolve();
      expect(shown).toMatchObject([{ id: 'maps/export', menu: 'file' }]);
      const [, entry] = commands.createEntries(tower);
      expect(entry).toMatchObject({ label: 'Room', disabled: false });
      (entry as { action: () => void }).action();
      expect(run).toHaveBeenLastCalledWith({ parent: tower.id });
      const button = (): HTMLElement | null => toolbar.element.querySelector('[title^="Room"]');
      expect(button()!.title).toBe('Room (Alt+R)');
      button()!.click();
      expect(run).toHaveBeenLastCalledWith({ parent: null });
      added.remove();
      expect(button()).toBeNull();
      expect(commands.createEntries(null)).toEqual([]);
      const menu = 'edit' as 'file';
      expect(() => easel.commands.add({ id: 'a', title: 'A', menu, run })).toThrow(
        'no menu "edit"',
      );
    });

    it('can change, and be only in the toolbar', async () => {
      const run = vi.fn();
      const options = { menu: 'none', toolbar: true, icon: 'server', tip: 'It bakes.' } as const;
      const bake = easel.commands.add({ id: 'bake', title: 'Bake', ...options, run });
      const log = easel.commands.add({ id: 'log', title: 'Log', toolbar: true, run });
      const buttons = (): HTMLElement[] => [
        ...toolbar.element.querySelectorAll<HTMLElement>('.package-tools button'),
      ];
      await Promise.resolve();
      expect(shown.map(({ title }) => title)).toEqual(['Log']);
      expect(buttons().map(({ title }) => title)).toEqual(['Bake. It bakes.', 'Log']);
      expect(buttons()[0]!.parentElement).toBe(buttons()[1]!.parentElement);
      expect(buttons()[0]!.hasAttribute('aria-pressed')).toBe(false);

      Object.assign(bake, { title: 'Stop Baking', tip: '', isActive: true, isBusy: true });
      const button = buttons()[0]!;
      expect([button.title, button.getAttribute('aria-label')]).toEqual(
        Array(2).fill('Stop Baking'),
      );
      expect(button.classList.contains('active')).toBe(true);
      expect(button.getAttribute('aria-pressed')).toBe('true');
      expect(button.getAttribute('aria-busy')).toBe('true');

      bake.isHidden = true;
      log.isHidden = true;
      await Promise.resolve();
      expect(shown).toEqual([]);
      expect(toolbar.element.querySelector('.package-tools')!.childElementCount).toBe(0);
      expect(commands.run('maps/bake')).toBe(false);
      log.isHidden = false;
      bake.isHidden = false;
      expect(buttons().map(({ title }) => title)).toEqual(['Stop Baking', 'Log']);
      bake.remove();
      bake.title = 'Bake';
      expect(buttons().map(({ title }) => title)).toEqual(['Log']);
    });

    it('can be a setting in the menu of the arrow beside Play', async () => {
      const run = vi.fn(() => void (setting.isActive = !setting.isActive));
      const tip = 'Play bakes first.';
      const setting = easel.commands.add({
        id: 'auto',
        title: 'Bake with Play',
        menu: 'play',
        tip,
        run,
      });
      easel.commands.add({ id: 'log', title: 'Log', menu: 'play', run: () => undefined });
      const items = (): HTMLElement[] => [
        ...toolbar.element.querySelectorAll<HTMLElement>('.play-menu [role^="menuitem"]'),
      ];
      const names = (): (string | null)[] => items().map(({ textContent }) => textContent);
      const others = ['1 instance', '2 instances', 'Pause while editing'];
      expect(names()).toEqual([...others, 'Bake with Play', 'Log']);
      const item = items()[3]!;
      expect([item.title, item.getAttribute('role')]).toEqual([tip, 'menuitem']);
      setting.isActive = true;
      expect(item.getAttribute('role')).toBe('menuitemcheckbox');
      expect(item.getAttribute('aria-checked')).toBe('true');
      item.click();
      expect(item.getAttribute('aria-checked')).toBe('false');
      await Promise.resolve();
      expect(shown).toEqual([]); // not in the menus of the window too

      setting.isHidden = true;
      expect(names()).toEqual([...others, 'Log']);
      setting.isHidden = false;
      expect(names()).toEqual([...others, 'Bake with Play', 'Log']);
      setting.remove();
      expect(names()).toEqual([...others, 'Log']);
    });

    it('report what goes wrong, also later', async () => {
      const run = (): Promise<void> => Promise.reject(new Error('No map'));
      easel.commands.add({ id: 'fill', title: 'Fill', run });
      expect(commands.run('maps/fill')).toBe(true);
      await vi.waitFor(() => expect(report).toHaveBeenCalledWith(new Error('No map')));
    });
  });

  it('writes files below public, and meshes', async () => {
    await easel.assets.write('public/maps/a.json', '{}');
    expect(writeAsset).toHaveBeenLastCalledWith('maps/a.json', '{}');
    const triangle = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
    await easel.assets.writeMesh('maps/wall.mesh.glb', triangle);
    const [path, contents] = writeAsset.mock.lastCall!;
    expect(path).toBe('maps/wall.mesh.glb');
    expect(new TextDecoder().decode((contents as Uint8Array).slice(0, 4))).toBe('glTF');
    await expect(easel.assets.writeMesh('maps/wall.glb', triangle)).rejects.toThrow('ends with');
    await expect(easel.assets.read('maps/b.json')).rejects.toThrow('There is no file maps/b.json');
  });

  it('remembers values for the user', () => {
    expect(easel.storage.get('grid', 1)).toBe(1);
    easel.storage.set('grid', { size: 0.5 });
    easel.storage.get('grid', { size: 1 }).size = 9;
    expect(easel.storage.get('grid', null)).toEqual({ size: 0.5 });
    expect(settings.current.packages).toEqual({ maps: { grid: { size: 0.5 } } });
    easel.storage.set('grid', undefined);
    expect(easel.storage.get('grid', 1)).toBe(1);
    expect(easel.storage.get('toString', 'nothing')).toBe('nothing');
  });

  describe('controls', () => {
    it('change a value of the package, which undo leaves alone', () => {
      const onChange = vi.fn();
      const size = easel.ui.number('Size', { value: 2, min: 0, max: 5, slider: true, onChange });
      const input = size.element.querySelector<HTMLInputElement>('input:not([type="range"])')!;
      const slider = size.element.querySelector<HTMLInputElement>('[type="range"]')!;
      slider.value = '3';
      slider.dispatchEvent(new Event('input'));
      expect(onChange).toHaveBeenCalledExactlyOnceWith(3);
      expect(size.value).toBe(3);
      expect(input.value).toBe('3');
      size.value = 4;
      expect(input.value).toBe('4');
      expect(onChange).toHaveBeenCalledOnce();
      expect(editor.history.canUndo).toBe(false);
    });

    it('can be of every kind', () => {
      const { ui } = easel;
      const items = [{ value: 'a', label: 'A' }];
      const controls = [
        ui.text('Name', { value: 'Wall', placeholder: 'Name' }),
        ui.checkbox('Snap', { value: true }),
        ui.select('Kind', { value: 'a', items }),
        ui.color('Color', { value: [1, 0, 0] }),
        ui.vector('Size', { value: [1, 2, 3] }),
      ];
      for (const { element } of controls) expect(element).toBeInstanceOf(HTMLElement);
      controls[0]!.disabled = true;
      expect(controls[0]!.element.inert).toBe(true);
      const row = ui.group('More', ui.row('Tools', ui.buttons()), ui.note('Hint'));
      expect(row.textContent).toContain('Hint');
      expect(ui.icon('<svg viewBox="0 0 16 16"></svg>')).toBeInstanceOf(SVGSVGElement);
    });

    it('have buttons that report errors', () => {
      const button = easel.ui.button('Fill', () => {
        throw new Error('No map');
      });
      button.click();
      expect(report).toHaveBeenCalledWith(new Error('No map'));
    });
  });
});
