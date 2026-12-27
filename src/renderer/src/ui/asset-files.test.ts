import { describe, expect, it, vi } from 'vitest';
import { materialToJson } from '../../../shared/materials';
import type { ProjectFile } from '../../../shared/project';
import { textureSettingsToJson } from '../../../shared/texture-settings';
import { Editor } from '../core/editor';
import { AssetFiles } from './asset-files';

const path = 'Wood.material.json';
const contents = {
  scripts: [],
  assets: [],
  folders: [],
  prefabs: [],
  files: [],
  problems: [],
  documents: [{ path, contents: materialToJson({}) }],
};

function start(writeProjectFile: (file: ProjectFile) => Promise<void>) {
  const { library, history } = new Editor();
  const notify = vi.fn();
  library.setContents(contents);
  const files = new AssetFiles(library, { writeProjectFile }, notify);
  const setGloss = (gloss: number): void => library.materials.change(path, { gloss }, history);
  return { library, history, notify, files, setGloss };
}

describe('AssetFiles', () => {
  it('writes the first and the last of several changes', async () => {
    const write = vi.fn(() => Promise.resolve());
    const { files, setGloss } = start(write);
    for (const gloss of [0.1, 0.2, 0.3]) setGloss(gloss);
    await Promise.resolve();
    setGloss(0.4);
    await files.settled();
    const glosses = write.mock.calls.map(([file]: unknown[]) => {
      return (JSON.parse((file as ProjectFile).contents) as { gloss: number }).gloss;
    });
    expect(glosses.at(-1)).toBe(0.4);
    expect(glosses.length).toBeLessThan(4);
  });

  it('keeps what is not written yet when the project is read again', async () => {
    let finish: () => void = () => undefined;
    const { library, history, files, setGloss } = start(
      () => new Promise((resolve) => (finish = resolve)),
    );
    setGloss(0.4);
    expect(files.withUnsaved(contents).documents).toEqual([
      { path, contents: materialToJson({ gloss: 0.4 }) },
    ]);
    finish();
    await files.settled();
    expect(files.withUnsaved(contents)).toBe(contents);

    library.changeTextureSettings(['a.png'], { mipmaps: false }, history);
    expect(files.withUnsaved(contents).textureSettings).toEqual({ 'a.png': { mipmaps: false } });
    const events = [{ time: 0.5, name: 'step' }];
    library.changeAnimEvents('Walk.anim.glb', events, history);
    expect(files.withUnsaved(contents).animEvents).toEqual({ 'Walk.anim.glb': events });
    history.undo();
    expect(library.animEvents).toEqual({});
  });

  it('writes the settings of images, and tells when that does not work', async () => {
    const write = vi.fn(() => Promise.reject(new Error('disk full')));
    const { library, history, notify, files } = start(write);
    library.changeTextureSettings(['a.png'], { mipmaps: false }, history);
    await files.settled();
    expect(write).toHaveBeenCalledWith({
      path: 'public/texture-settings.json',
      contents: textureSettingsToJson({ 'a.png': { mipmaps: false } }),
    });
    expect(notify).toHaveBeenCalledWith('Could not save texture-settings.json: disk full');
  });
});
