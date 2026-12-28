// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { animGraphToJson, EMPTY_ANIM_GRAPH } from '../../../shared/anim-graph';
import type { EaselBridge, OpenProject } from '../../../shared/ipc';
import { materialToJson } from '../../../shared/materials';
import type { ProjectContents } from '../../../shared/project';
import { ScriptComponent } from '../core/components/script';
import { Editor } from '../core/editor';
import { DocumentController } from './document-controller';
import { ProjectController } from './project-controller';
import { askToSaveChanges } from './save-question';
import { UserSettingsStore } from './user-settings';

vi.mock('./save-question', () => ({ askToSaveChanges: vi.fn() }));

const script = (name: string) => ({ name, path: `src/${name}.mjs`, attributes: [] });

function contents(scripts: string[], problems: string[] = []): ProjectContents {
  return {
    scripts: scripts.map(script),
    assets: [],
    folders: [],
    prefabs: [],
    files: [],
    problems,
  };
}

function openProject(open: Partial<OpenProject>, changes: Partial<EaselBridge> = {}) {
  const editor = new Editor();
  const notify = vi.fn();
  let sendChange: (contents: ProjectContents) => void = () => undefined;
  const project = { path: '/games/rocket', name: 'Rocket' };
  const unused = () => Promise.reject(new Error('not used'));
  const bridge: EaselBridge = {
    problems: {} as EaselBridge['problems'],
    build: {} as EaselBridge['build'],
    versions: {} as EaselBridge['versions'],
    claude: {} as EaselBridge['claude'],
    packages: {} as EaselBridge['packages'],
    programs: {} as EaselBridge['programs'],
    projectFiles: {} as EaselBridge['projectFiles'],
    packagePlay: {} as EaselBridge['packagePlay'],
    editorPlay: {} as EaselBridge['editorPlay'],
    buildSteps: {} as EaselBridge['buildSteps'],
    projects: {} as EaselBridge['projects'],
    settings: {} as EaselBridge['settings'],
    updates: {} as EaselBridge['updates'],
    recovery: {} as EaselBridge['recovery'],
    getProject: () =>
      Promise.resolve({
        project,
        contents: contents([]),
        scene: null,
        recovered: [],
        userSettings: undefined,
        ...open,
      }),
    onProjectChanged: (listener) => {
      sendChange = listener;
      return () => undefined;
    },
    openScene: unused,
    openSceneFile: unused,
    saveScene: unused,
    saveSceneAs: unused,
    readScenesWithPrefabs: () => Promise.resolve([]),
    writeProjectFile: unused,
    setUnsavedAssets: () => Promise.resolve(),
    createFolder: unused,
    createScript: unused,
    createFile: unused,
    writeAssets: unused,
    importFiles: unused,
    copyFiles: unused,
    splitModel: unused,
    moveFiles: unused,
    askBeforeDelete: () => Promise.resolve({ fileCount: 1, trash: 'Trash', users: [] }),
    deleteFiles: unused,
    showInExplorer: unused,
    openInCodeEditor: unused,
    saveUserSettings: () => undefined,
    savePicture: unused,
    readSceneViewControls: () =>
      Promise.resolve({ lookSensitivity: 1, drawLessInBackground: true }),
    play: unused,
    updatePlay: unused,
    startPhoneTest: unused,
    stopPhoneTest: unused,
    setDocumentState: () => undefined,
    setAltMenuSuppressed: () => undefined,
    setPackageCommands: () => undefined,
    setPackageTools: () => undefined,
    readMenu: () => Promise.resolve([]),
    runMenuAction: () => Promise.resolve(),
    onMenuCommand: () => () => undefined,
    ...changes,
  };
  const documents = new DocumentController(editor, bridge, notify);
  const settings = new UserSettingsStore((next) => bridge.saveUserSettings(next));
  const confirmDelete = vi.fn(() => Promise.resolve(true));
  const controller = new ProjectController(
    editor,
    documents,
    bridge,
    notify,
    settings,
    undefined,
    undefined,
    confirmDelete,
  );
  const loaded = controller.load();
  return {
    editor,
    notify,
    loaded,
    controller,
    settings,
    confirmDelete,
    change: (next: ProjectContents) => sendChange(next),
  };
}

function sceneFile(objectName: string): string {
  const editor = new Editor();
  editor.rename(editor.createEmpty(), objectName);
  return editor.serialize();
}

describe('ProjectController', () => {
  it('opens the scene of the project and offers its scripts', async () => {
    const scene = { path: '/games/rocket/public/Pad.scene.json', contents: sceneFile('Pad') };
    const { editor, loaded } = openProject({ scene, contents: contents(['fly']) });
    await loaded;
    expect(editor.library.scripts.map((s) => s.name)).toEqual(['fly']);
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Pad']);
    expect(editor.document).toMatchObject({ path: scene.path, dirty: false });
    expect(document.title).toBe('Pad - Rocket - Easel');
  });

  it('keeps a scene the user started while the project was loading', async () => {
    const scene = { path: '/games/rocket/public/Pad.scene.json', contents: sceneFile('Pad') };
    const { editor, loaded } = openProject({ scene });
    editor.createEmpty();
    editor.history.flush();
    await loaded;
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['GameObject']);
    expect(document.title).toBe('Untitled* - Rocket - Easel');
  });

  it('updates the scripts when the folder changes and reports each problem once', async () => {
    const { editor, loaded, notify, change } = openProject({});
    await loaded;
    change(contents(['fly'], ['broken.mjs: unexpected token']));
    expect(editor.library.findScript('fly')).toBeDefined();
    expect(notify.mock.calls).toEqual([['broken.mjs: unexpected token'], ['Scripts reloaded']]);

    notify.mockClear();
    change(contents(['fly'], ['broken.mjs: unexpected token']));
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('opening scenes in the ProjectController', () => {
  const path = '/games/rocket/public/levels/Pad.scene.json';

  it('opens a scene file of the project', async () => {
    const openSceneFile = vi.fn(() => Promise.resolve({ path, contents: sceneFile('Pad') }));
    const { loaded, controller, editor } = openProject({}, { openSceneFile });
    await loaded;
    await controller.openScene('public/levels/Pad.scene.json');
    expect(openSceneFile).toHaveBeenCalledWith('public/levels/Pad.scene.json');
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Pad']);
    expect(editor.document).toMatchObject({ name: 'Pad', path, dirty: false });
  });

  it('asks before it discards changes, and keeps the scene if they are kept', async () => {
    const openSceneFile = vi.fn(() => Promise.resolve({ path, contents: sceneFile('Pad') }));
    const { loaded, controller, editor } = openProject({}, { openSceneFile });
    await loaded;
    editor.createEmpty();
    vi.mocked(askToSaveChanges).mockResolvedValue('cancel');
    await controller.openScene('public/levels/Pad.scene.json');
    expect(askToSaveChanges).toHaveBeenCalled();
    expect(openSceneFile).not.toHaveBeenCalled();
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['GameObject']);
  });

  it('writes an empty scene named after its file, without opening it', async () => {
    const createFile = vi.fn(() =>
      Promise.resolve({ contents: contents([]), moved: [], problem: null }),
    );
    const { loaded, controller, editor } = openProject({}, { createFile });
    await loaded;
    expect(await controller.createScene('levels/Arena.scene.json')).toBe(true);
    const [[file, written]] = createFile.mock.calls as unknown as [[string, string]];
    expect(file).toBe('levels/Arena.scene.json');
    const scene = { format: 'easel-scene', name: 'Arena', objects: [] };
    expect(JSON.parse(written)).toMatchObject(scene);
    expect(editor.document.path).toBeNull();

    await controller.createMaterial('Gold.material.json');
    const material = ['Gold.material.json', materialToJson({})];
    expect(createFile.mock.lastCall).toEqual(material);

    await controller.createAnimGraph('Robot.animgraph.json');
    const graph = ['Robot.animgraph.json', animGraphToJson(EMPTY_ANIM_GRAPH)];
    expect(createFile.mock.lastCall).toEqual(graph);
  });

  it('tells the user why a scene could not be opened', async () => {
    const message = "Error invoking remote method 'easel:open-scene-file': Error: ENOENT";
    const openSceneFile = vi.fn(() => Promise.reject(new Error(message)));
    const { loaded, controller, notify } = openProject({}, { openSceneFile });
    await loaded;
    await controller.openScene('public/Gone.scene.json');
    expect(notify).toHaveBeenCalledWith('Could not open public/Gone.scene.json: ENOENT');
  });
});

describe('replacing files with the ProjectController', () => {
  const path = '/games/rocket/public/Pad.scene.json';
  const scene = { path, contents: sceneFile('Pad') };
  const names = (editor: Editor) => editor.scene.roots.map((o) => o.name);

  it('shows the open scene as it is afterwards', async () => {
    let contents = scene.contents;
    const openSceneFile = () => Promise.resolve({ path, contents });
    const { loaded, controller, editor } = openProject({ scene }, { openSceneFile });
    await loaded;
    const before = editor.scene;
    expect(await controller.replaceFiles(() => Promise.resolve('Done'))).toBe('Done');
    expect(editor.scene).toBe(before);

    const failing = controller.replaceFiles(() => {
      expect(document.body.inert).toBe(true);
      contents = sceneFile('Tower');
      return Promise.reject(new Error('Conflict'));
    });
    await expect(failing).rejects.toThrow('Conflict');
    expect(document.body.inert).toBe(false);
    expect(names(editor)).toEqual(['Tower']);
    expect(editor.document).toMatchObject({ path, dirty: false });
  });

  it('keeps the open scene if its file is gone', async () => {
    let isThere = true;
    const openSceneFile = () =>
      isThere ? Promise.resolve(scene) : Promise.reject(new Error('ENOENT'));
    const { loaded, controller, editor, notify } = openProject({ scene }, { openSceneFile });
    await loaded;
    await controller.replaceFiles(() => Promise.resolve((isThere = false)));
    expect(names(editor)).toEqual(['Pad']);
    expect(editor.document).toMatchObject({ path: null, dirty: true });
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('is gone'));
  });

  it('does nothing while there are unsaved changes', async () => {
    const { loaded, controller, editor } = openProject({ scene });
    await loaded;
    editor.createEmpty();
    const action = vi.fn();
    await expect(controller.replaceFiles(action)).rejects.toThrow('unsaved changes');
    editor.undo();
    editor.library.setPreload(['a.png'], true, editor.history);
    await expect(controller.replaceFiles(action)).rejects.toThrow('a.png has unsaved changes');
    expect(action).not.toHaveBeenCalled();
  });
});

describe('the code editor in the ProjectController', () => {
  it('opens the project, or a file of it', async () => {
    const openInCodeEditor = vi.fn(() => Promise.resolve());
    const { loaded, controller, notify } = openProject({}, { openInCodeEditor });
    await loaded;
    await controller.openInCodeEditor(null);
    await controller.openInCodeEditor('src/scripts/walk.mjs');
    expect(openInCodeEditor.mock.calls).toEqual([[null], ['src/scripts/walk.mjs']]);
    expect(notify).not.toHaveBeenCalled();
  });

  it('tells the user why it could not be opened, without the words Electron adds', async () => {
    const message = "Error invoking remote method 'easel:open-in-code-editor': Error: No editor";
    const openInCodeEditor = vi.fn(() => Promise.reject(new Error(message)));
    const { loaded, controller, notify } = openProject({}, { openInCodeEditor });
    await loaded;
    await controller.openInCodeEditor(null);
    expect(notify).toHaveBeenCalledWith('Could not open the code editor. No editor');
  });
});

describe('creating scripts in the ProjectController', () => {
  it('shows the new script, and says why when it was not made', async () => {
    const written = contents(['enemy']);
    const createScript = vi.fn(() =>
      Promise.resolve({ contents: written, moved: [], problem: null }),
    );
    const { loaded, controller, editor } = openProject({}, { createScript });
    await loaded;
    expect(await controller.createScript('../src/scripts/enemy.mjs')).toBe(true);
    expect(createScript).toHaveBeenCalledWith('../src/scripts/enemy.mjs', undefined);
    expect(editor.library.findScript('enemy')).toBeDefined();
  });

  it('reports a problem, and returns false', async () => {
    const problem = 'There already is a scripts/enemy.mjs.';
    const createScript = () => Promise.resolve({ contents: contents([]), moved: [], problem });
    const { loaded, controller, notify } = openProject({}, { createScript });
    await loaded;
    expect(await controller.createScript('../src/scripts/enemy.mjs')).toBe(false);
    expect(notify).toHaveBeenCalledWith(problem);
  });
});

describe('settings of the user in the ProjectController', () => {
  const view = { camera: null, collapsed: ['tower'], hidden: [] };

  it('are loaded when the folders are known, and before the scene opens', async () => {
    const scene = { path: '/games/rocket/public/Pad.scene.json', contents: sceneFile('Pad') };
    const { editor, loaded, settings } = openProject({
      scene,
      contents: { ...contents([]), folders: ['levels'] },
      userSettings: { tool: 'scale' },
    });
    const seen = vi.fn();
    settings.events.on('loaded', ({ tool }) => {
      seen(tool, editor.library.folders, editor.document.path);
    });
    await loaded;
    expect(seen.mock.calls).toEqual([['scale', ['levels'], null]]);
  });

  it('follow scenes that are moved', async () => {
    const saveUserSettings = vi.fn();
    const moved = [{ from: 'levels', to: 'old/levels' }];
    const { loaded, controller } = openProject(
      { userSettings: { scenes: { 'public/levels/Pad.scene.json': view, 'C:/other.json': view } } },
      {
        saveUserSettings,
        moveFiles: () => Promise.resolve({ contents: contents([]), moved, problem: null }),
      },
    );
    await loaded;
    expect(saveUserSettings).not.toHaveBeenCalled();
    await controller.move(moved);
    expect(saveUserSettings).toHaveBeenCalledOnce();
    expect(saveUserSettings.mock.calls[0]).toMatchObject([
      { scenes: { 'public/old/levels/Pad.scene.json': view, 'C:/other.json': view } },
    ]);
  });
});

describe('changing files with the ProjectController', () => {
  const file = (path: string) => ({ path: `public/${path}`, size: 10, modified: 0 });
  const withFiles = (...paths: string[]): ProjectContents => ({
    ...contents([]),
    files: paths.map(file),
  });
  const scene = {
    path: 'C:\\games\\rocket\\public\\levels\\Pad.scene.json',
    contents: sceneFile('Pad'),
  };

  it('keeps the open scene connected to its file and to the assets in it', async () => {
    const moved = [{ from: 'levels', to: 'old/levels' }];
    const { editor, loaded, controller } = openProject(
      { scene, contents: withFiles('levels/Pad.scene.json', 'levels/sky.png') },
      {
        moveFiles: () =>
          Promise.resolve({
            contents: withFiles('old/levels/Pad.scene.json', 'old/levels/sky.png'),
            moved,
            problem: null,
          }),
      },
    );
    await loaded;
    const pad = editor.scene.roots[0]!;
    editor.addComponent(pad, new ScriptComponent('sky', { attributes: { map: 'levels/sky.png' } }));

    expect(await controller.move(moved)).toBe(true);
    expect(editor.document.path).toBe('C:\\games\\rocket\\public\\old\\levels\\Pad.scene.json');
    const attributes = editor.scene.roots[0]?.components.at(-1)?.toJSON()['attributes'];
    expect(attributes).toEqual({ map: 'old/levels/sky.png' });
  });

  it('asks where to save the open scene after its file was deleted', async () => {
    const result = { contents: withFiles(), moved: [], problem: null };
    const { editor, loaded, controller } = openProject(
      { scene, contents: withFiles('levels/Pad.scene.json') },
      { deleteFiles: () => Promise.resolve(result) },
    );
    await loaded;
    expect(editor.document.dirty).toBe(false);
    expect(await controller.delete(['levels'])).toBe(true);
    expect(editor.document).toMatchObject({ name: 'Pad', path: null, dirty: true });
  });

  it('imports files, and tells what of them was left out', async () => {
    const importFiles = vi.fn(() =>
      Promise.resolve({
        contents: withFiles('models/sky.png'),
        moved: [],
        problem: 'a.fbx cannot be used.\nb.fbx cannot be used.',
        added: ['models/sky.png'],
        warnings: ['Robot.glb: its cameras were left out.'],
      }),
    );
    const { loaded, controller, editor, notify } = openProject({}, { importFiles });
    await loaded;
    const files = [{ name: 'sky.png' }, { name: 'a.fbx' }, { name: 'b.fbx' }];
    expect(await controller.importFiles(files, 'models')).toEqual(['models/sky.png']);
    expect(importFiles).toHaveBeenCalledWith(files, 'models');
    expect(editor.library.files.map((f) => f.path)).toEqual(['models/sky.png']);
    expect(notify.mock.calls).toEqual([
      ['a.fbx cannot be used.\nb.fbx cannot be used.'],
      ['Robot.glb: its cameras were left out.'],
    ]);
  });

  it('tells about models that were updated, also while Easel was closed', async () => {
    const updated = (...warnings: string[]): ProjectContents => ({
      ...contents([]),
      updatedModels: [{ name: 'Robot', prefab: null, warnings }],
    });
    const { loaded, notify, change } = openProject({ contents: updated() });
    await loaded;
    change(updated('Robot.glb: The material Glass has clear coat, which is not supported.'));
    change(contents([]));
    expect(notify.mock.calls).toEqual([
      ['Updated Robot'],
      ['Updated Robot\nRobot.glb: The material Glass has clear coat, which is not supported.'],
    ]);
  });

  it('writes what packages ask for together in one go, and tells each what went wrong', async () => {
    const problem = 'b.json is not an asset.';
    const writeAssets = vi.fn<EaselBridge['writeAssets']>((files) => {
      const problems = files.map(({ path }) => (path === 'b.json' ? problem : null));
      return Promise.resolve({ contents: withFiles('a.json'), moved: [], problem: null, problems });
    });
    const { editor, loaded, controller } = openProject({}, { writeAssets });
    await loaded;
    const [a, b, c] = ['a.json', 'b.json', 'c.json'].map((path) =>
      controller.writeAsset(path, '{}'),
    );
    await expect(b).rejects.toThrow(problem);
    await Promise.all([a, c]);
    expect(editor.library.files.map(({ path }) => path)).toEqual(['a.json']);
    await controller.writeAsset('d.json', '{}');
    const written = writeAssets.mock.calls.map(([files]) => files.map(({ path }) => path));
    expect(written).toEqual([['a.json', 'b.json', 'c.json'], ['d.json']]);

    writeAssets.mockRejectedValueOnce(new Error('No disk'));
    await expect(controller.writeAsset('e.json', '{}')).rejects.toThrow('No disk');
  });

  it('tells why something was not done, and nothing when it was cancelled', async () => {
    const problem = 'There already is a levels.';
    const { loaded, controller, notify, confirmDelete } = openProject(
      {},
      { createFolder: () => Promise.resolve({ contents: contents([]), moved: [], problem }) },
    );
    await loaded;
    confirmDelete.mockResolvedValueOnce(false);
    // Deleting would reject, so this also shows that nothing was deleted.
    expect(await controller.delete(['levels'])).toBe(false);
    expect(notify).not.toHaveBeenCalled();
    expect(await controller.createFolder('levels')).toBe(false);
    expect(notify.mock.calls).toEqual([[problem]]);
  });
});
