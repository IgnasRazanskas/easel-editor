import { beforeEach, expect, it, vi } from 'vitest';
import { CLAUDE_TOOLS, DESCRIBE_EDITOR, SAVE_AFTER_CHANGE } from '../../../shared/claude-tools';
import type { ToolResult } from '../../../shared/claude';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { packageWith } from '../core/package-types.test-helpers';
import { Scene } from '../core/scene';
import { sceneToJSON } from '../core/serialization';
import { describeEditor, describeProject, openScenePath } from './claude-context';
import { runClaudeTool, type ToolContext } from './claude-tools';

const ROOT = 'C:\\Games\\Maze\\';
let editor: Editor;
let context: ToolContext;

const setFiles = (...paths: string[]): void => {
  editor.library.setContents({
    scripts: [{ name: 'rotate', path: 'src/scripts/rotate.mjs', attributes: [] }],
    assets: [{ path: 'crate.png', type: 'texture' }],
    files: paths.map((path) => ({ path: `public/${path}`, size: 1, modified: 1 })),
  });
};

const openFile = (path: string): void =>
  editor.openScene(sceneToJSON(new Scene()), ROOT + path.replaceAll('/', '\\'));

beforeEach(() => {
  editor = new Editor();
  setFiles('scenes/Main.scene.json', 'crate.png');
  openFile('public/scenes/Main.scene.json');
  context = {
    editor,
    documents: {
      openSceneFile: vi.fn((path: string) => {
        openFile(path);
        return Promise.resolve();
      }),
      save: vi.fn(() => {
        if (editor.focus) editor.prefabs.saveOpen();
        else editor.markSaved(editor.document.path!);
        return Promise.resolve(true);
      }),
      saveAll: vi.fn(() => {
        if (editor.focus?.dirty) editor.prefabs.saveOpen();
        const { path, dirty } = editor.document;
        if (dirty && path !== null) editor.markSaved(path);
        return Promise.resolve(!dirty || path !== null);
      }),
      openPrefab: (prefab) => {
        editor.openPrefab(prefab);
        return Promise.resolve();
      },
      closePrefab: () => {
        editor.closePrefab();
        return Promise.resolve(true);
      },
    },
    files: {
      createScene: vi.fn((path: string) => {
        setFiles('scenes/Main.scene.json', path);
        return Promise.resolve(true);
      }),
    },
    view: null,
    settled: () => Promise.resolve(),
    play: vi.fn(() => Promise.resolve(true)),
    packageTool: () => undefined,
    offerPackage: vi.fn(),
  };
});

const run = (name: string, input: Record<string, unknown> = {}): Promise<ToolResult> =>
  runClaudeTool(context, name, input);

async function ok(name: string, input: Record<string, unknown> = {}): Promise<string> {
  const { text, isError } = await run(name, input);
  expect(isError, text).toBeUndefined();
  return text;
}

async function fails(name: string, input: Record<string, unknown> = {}): Promise<string> {
  const { text, isError } = await run(name, input);
  expect(isError, text).toBe(true);
  return text;
}

const find = (name: string): GameObject =>
  [...editor.scene.objects()].find((object) => object.name === name)!;

it('runs the tools of packages, and saves after those that change something', async () => {
  let changes = false;
  context.packageTool = (name) =>
    name === 'maps_plant'
      ? {
          changes,
          run: ({ name }) => {
            if (name === undefined) return Promise.reject(new Error('Which name?'));
            editor.createEmpty();
            return Promise.resolve(`Planted ${JSON.stringify(name)}.`);
          },
        }
      : undefined;
  expect(await ok('maps_plant', { name: 'Oak' })).toBe('Planted "Oak".');
  expect(editor.document.dirty).toBe(true);
  expect(editor.history.canUndo).toBe(true);
  changes = true;
  await ok('maps_plant', { name: 'Fir' });
  expect(editor.document.dirty).toBe(false);
  expect(editor.history.canUndo).toBe(false);
  expect(await fails('maps_plant')).toBe('Which name?');
  expect(await fails('maps_cut')).toBe('There is no tool maps_cut.');
});

it('describes the editor for the task list, and saves first only when asked to', async () => {
  editor.createEmpty();
  const described = JSON.parse(await ok(DESCRIBE_EDITOR, { save: false })) as object;
  expect(described).toEqual({ editor: describeEditor(editor), project: describeProject(editor) });
  expect(editor.document.dirty).toBe(true);
  await ok(DESCRIBE_EDITOR, { save: true });
  expect(editor.document.dirty).toBe(false);
  expect(editor.history.canUndo).toBe(true);
});

it('has every tool that Claude is offered', async () => {
  for (const { name, inMain } of CLAUDE_TOOLS) {
    if (inMain && name !== 'play') continue;
    expect((await run(name)).text).not.toContain('There is no tool');
  }
});

it('places objects and keeps the selection of the user', async () => {
  await ok('create_objects', { objects: [{ name: 'Crate', position: [1.4, 0, 0] }] });
  const crate = find('Crate');
  editor.select(null);
  await ok('place_objects', { ids: [crate.id], action: 'snap-to-grid' });
  expect(crate.transform.position).toEqual([1, 0, 0]);
  expect(editor.selection).toEqual([]);
  expect(await fails('place_objects', { ids: [crate.id], action: 'set-to-view' })).toContain(
    'Scene view',
  );
  await fails('place_objects', { ids: [crate.id], action: 'view-to-object' });
});

it('edits the scene', async () => {
  const text = await ok('create_objects', { objects: [{ name: 'Crate' }, { name: 'Lid' }] });
  const [crate, lid] = [find('Crate'), find('Lid')];
  expect(text).toBe(`Created:\n- Crate [${crate.id}]\n- Lid [${lid.id}]`);

  await ok('move_objects', { ids: [lid.id], parent: crate.id });
  expect(lid.parent).toBe(crate);
  await ok('update_objects', {
    objects: [{ id: crate.id, components: [{ type: 'script:rotate' }] }],
  });
  expect(await ok('get_objects', { ids: [crate.id] })).toContain('script:rotate');
  await ok('duplicate_objects', { ids: [crate.id] });
  await ok('delete_objects', { ids: [crate.id] });
  expect(await ok('get_scene')).toContain('- Crate (1) [');
});

it('saves and forgets the undo history after a change', async () => {
  editor.createEmpty();
  await ok('get_scene');
  expect(editor.document.dirty).toBe(true);
  expect(editor.history.canUndo).toBe(true);

  await ok('create_objects', { objects: [{ name: 'Crate' }] });
  expect(editor.document.dirty).toBe(false);
  expect(editor.history.canUndo).toBe(false);

  editor.createEmpty();
  editor.undo();
  await ok(SAVE_AFTER_CHANGE);
  expect(editor.history.canRedo).toBe(false);
  expect(editor.document.dirty).toBe(false);
});

it('keeps the undo history of a scene that has no file', async () => {
  editor.newScene();
  expect(await ok('create_objects', { objects: [{ name: 'Crate' }] })).toContain('not saved');
  expect(editor.history.canUndo).toBe(true);
  expect(editor.document.dirty).toBe(true);
});

it('waits until the user let go of a gizmo', async () => {
  editor.history.begin('Move');
  const call = ok('create_objects', { objects: [{ name: 'Crate' }] });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(editor.scene.size).toBe(0);
  editor.history.end();
  await call;
  expect(editor.scene.size).toBe(1);
});

it('makes and edits prefabs', async () => {
  await ok('create_objects', { objects: [{ name: 'Crate' }] });
  const { id } = find('Crate');
  expect(await ok('create_prefab', { object: id })).toContain('prefabs/Crate.prefab.json');
  await ok('create_objects', { objects: [{ prefab: 'prefabs/Crate.prefab.json' }] });
  await ok('update_objects', { objects: [{ id, tags: ['box'] }] });
  await ok('apply_to_prefab', { object: id });
  expect(find('Crate (1)').tags).toEqual(['box']);

  expect(await ok('open_prefab', { path: 'prefabs/Crate.prefab.json' })).toContain('Prefab mode');
  // A change of the user is not saved yet.
  editor.createEmpty();
  expect(await fails('close_prefab')).toContain('unsaved');
  editor.undo();
  await ok('create_objects', { objects: [{ name: 'Lid' }] });
  expect(editor.focus!.dirty).toBe(false);
  expect(editor.history.canUndo).toBe(false);
  expect(await fails('delete_objects', { ids: [editor.focus!.root.id] })).toContain('root');
  expect(await ok('save')).toBe('Saved prefabs/Crate.prefab.json.');
  await ok('close_prefab');
  expect(editor.document.dirty).toBe(false);
  expect(editor.history.canUndo).toBe(false);
  expect(find('Crate').children.map((child) => child.name)).toEqual(['Lid']);
});

it('does not lose changes when it opens a scene', async () => {
  editor.createEmpty();
  expect(await fails('create_scene', { path: 'scenes/Two' })).toContain('unsaved changes');
  await ok('save');
  expect(await ok('create_scene', { path: 'public/scenes/Two' })).toContain(
    'Open scene: scenes/Two.scene.json',
  );
  expect(await fails('create_scene', { path: 'scenes/two' })).toContain('exists already');
  expect(await fails('open_scene', { path: 'scenes/Three.scene.json' })).toContain('scenes/Two');
  await ok('open_scene', { path: 'scenes/Main.scene.json' });
  expect(openScenePath(editor)).toBe('scenes/Main.scene.json');
});

it('changes the scene settings', async () => {
  const text = await ok('update_scene_settings', { settings: { fog: 'linear', exposure: -1 } });
  expect(text).toContain('exposure became 0');
  expect(editor.scene.settings.fog).toBe('linear');
  expect(await fails('update_scene_settings', { settings: { mist: 1 } })).toContain('gravity');
});

it('lists what there is', async () => {
  expect(await ok('get_project', { kind: 'assets', search: 'CRATE' })).toContain('crate.png');
  expect(await ok('get_component_types')).toContain('script:rotate');
  expect(await ok('get_component_types', { types: ['light'] })).toContain('"intensity":1');
  expect(await fails('get_project', { kind: 'music' })).toContain('scenes, scripts');
});

it('leaves it to the user whether a package is added', async () => {
  const url = 'https://github.com/ada/tween';
  expect(await ok('add_package', { url })).toContain('Easel asks the user');
  expect(context.offerPackage).toHaveBeenCalledWith(url);
  for (const wrong of [undefined, 'tween', 'javascript:alert(1)']) {
    expect(await fails('add_package', { url: wrong })).toContain('https address');
  }
  expect(context.offerPackage).toHaveBeenCalledOnce();
});

it('lists the components that packages add', async () => {
  const definition = { type: 'inventory:container', title: 'Container', property: 'container' };
  const packages = [packageWith('inventory', [definition])];
  editor.library.setContents({ scripts: [], assets: [], packages });
  expect(await ok('get_component_types')).toContain(
    'inventory:container (Container, of the package inventory)',
  );
  expect(describeProject(editor)).toContain('- inventory: Adds the components inventory:container');
});

it('describes the open scene, the selection and the project', () => {
  const crate = editor.createEmpty();
  editor.rename(crate, 'Crate');
  expect(describeEditor(editor)).toBe(
    [
      'Open scene: scenes/Main.scene.json (has unsaved changes)',
      'Objects of the open scene (name [id] components):',
      `- Crate [${crate.id}]`,
      'Selected:',
      `Crate [${crate.id}]`,
    ].join('\n'),
  );
  const project = describeProject(editor);
  expect(project).toContain('- scenes/Main.scene.json');
  expect(project).toContain('- script:rotate src/scripts/rotate.mjs');
  expect(project).toContain('Prefabs, below public/: none');
  expect(project).toContain('- crate.png (texture)');
});
