import { expect, it, vi } from 'vitest';
import type { UnsavedAssets } from '../../../shared/ipc';
import { materialToJson } from '../../../shared/materials';
import type { ProjectFile } from '../../../shared/project';
import { textureSettingsToJson } from '../../../shared/texture-settings';
import { Editor } from '../core/editor';
import { AssetFiles } from './asset-files';

const path = 'Wood.material.json';

function start(write: (file: ProjectFile) => Promise<void> = () => Promise.resolve()) {
  const { library, history } = new Editor();
  const notify = vi.fn();
  library.setContents({
    scripts: [],
    assets: [],
    documents: [{ path, contents: materialToJson({}) }],
  });
  const writeProjectFile = vi.fn(write);
  const setUnsavedAssets = vi.fn((_: UnsavedAssets) => Promise.resolve());
  const files = new AssetFiles(library, { writeProjectFile, setUnsavedAssets }, notify);
  const setGloss = (gloss: number): void => library.materials.change(path, { gloss }, history);
  return { library, history, notify, files, setGloss, writeProjectFile, setUnsavedAssets };
}

const wood = (gloss: number) => ({ path, contents: materialToJson({ gloss }) });

it('writes nothing until it is saved, and tells what is not saved', async () => {
  const { library, history, files, setGloss, writeProjectFile, setUnsavedAssets } = start();
  for (const gloss of [0.1, 0.2, 0.3]) setGloss(gloss);
  history.flush();
  await files.settled();
  expect(writeProjectFile).not.toHaveBeenCalled();
  expect(setUnsavedAssets.mock.calls).toEqual([[{ files: [wood(0.3)], assets: [path] }]]);

  expect(await files.save()).toBe(true);
  expect(writeProjectFile.mock.calls).toEqual([[{ ...wood(0.3), path: `public/${path}` }]]);
  await files.settled();
  expect(setUnsavedAssets).toHaveBeenLastCalledWith({ files: [], assets: [] });
  expect(library.unsaved.size).toBe(0);
  history.undo();
  expect([...library.unsaved]).toEqual([path]); // the file has the change
});

it('keeps what is changed while it saves', async () => {
  let finish: () => void = () => undefined;
  const { library, files, setGloss } = start(() => new Promise((resolve) => (finish = resolve)));
  setGloss(0.3);
  const saving = files.save();
  await vi.waitFor(() => expect(files['bridge'].writeProjectFile).toHaveBeenCalled());
  setGloss(0.4);
  finish();
  expect(await saving).toBe(true);
  expect(library.unsavedFiles()).toMatchObject([wood(0.4)]);
});

it('saves only some of the assets, also when their settings are in one file', async () => {
  const { library, history, files, writeProjectFile } = start();
  library.changeTextureSettings(['a.png', 'b.png'], { mipmaps: false }, history);
  await files.save(['a.png']);
  expect(writeProjectFile).toHaveBeenCalledWith({
    path: 'public/texture-settings.json',
    contents: textureSettingsToJson({ 'a.png': { mipmaps: false } }),
  });
  expect([...library.unsaved]).toEqual(['b.png']);
});

it('tells when a file cannot be saved, which stays unsaved', async () => {
  const { library, notify, files, setGloss } = start(() => Promise.reject(new Error('disk full')));
  setGloss(0.3);
  expect(await files.save()).toBe(false);
  expect(notify).toHaveBeenCalledWith(`Could not save ${path}: disk full`);
  expect([...library.unsaved]).toEqual([path]);
});
