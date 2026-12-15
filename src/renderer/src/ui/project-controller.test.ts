// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { EaselBridge, OpenProject } from '../../../shared/ipc';
import type { ProjectContents } from '../../../shared/project';
import { Editor } from '../core/editor';
import { DocumentController } from './document-controller';
import { ProjectController } from './project-controller';

const script = (name: string) => ({ name, path: `src/${name}.mjs`, attributes: [] });

function contents(scripts: string[], problems: string[] = []): ProjectContents {
  return { scripts: scripts.map(script), assets: [], folders: [], prefabs: [], problems };
}

function openProject(open: Partial<OpenProject>) {
  const editor = new Editor();
  const notify = vi.fn();
  let sendChange: (contents: ProjectContents) => void = () => undefined;
  const project = { path: '/games/rocket', name: 'Rocket' };
  const unused = () => Promise.reject(new Error('not used'));
  const bridge: EaselBridge = {
    projects: {} as EaselBridge['projects'],
    getProject: () => Promise.resolve({ project, contents: contents([]), scene: null, ...open }),
    onProjectChanged: (listener) => {
      sendChange = listener;
      return () => undefined;
    },
    openScene: unused,
    saveScene: unused,
    saveSceneAs: unused,
    readScenesWithPrefabs: () => Promise.resolve([]),
    writeProjectFile: unused,
    play: unused,
    setDocumentState: () => undefined,
    setAltMenuSuppressed: () => undefined,
    confirmDiscard: unused,
    onMenuCommand: () => () => undefined,
  };
  const documents = new DocumentController(editor, bridge, notify);
  const loaded = new ProjectController(editor, documents, bridge, notify).load();
  return { editor, notify, loaded, change: (next: ProjectContents) => sendChange(next) };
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
