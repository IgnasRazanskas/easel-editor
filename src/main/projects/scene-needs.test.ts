import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { EASEL_API } from '../../shared/packages';
import { createProject } from './create-project';
import { updateGameFiles } from './game-files';
import { useTestComputer } from './packages.test-helpers';
import { checkSceneNeeds, questionAboutNeeds } from './scene-needs';
import { gameApi } from './template/easel-packages.mjs';

const computer = useTestComputer();
const MAIN = 'public/scenes/Main.scene.json';

it('offers newer files of Easel to a game whose files would ignore something of its scenes', async () => {
  const game = join(computer().root, 'game');
  await createProject(game);
  const write = (path: string, data: object): void => {
    mkdirSync(dirname(join(game, path)), { recursive: true });
    writeFileSync(join(game, path), JSON.stringify(data));
  };
  const objects = (fields: object): object => ({ objects: [{ id: 'a', name: 'A', ...fields }] });
  write(MAIN, objects({ static: true }));
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull(); // it is new enough

  writeFileSync(join(game, 'src/easel/api.json'), '{ "api": 4 }\n'); // as Easel wrote it
  const loader = join(game, 'src/easel/load-scene.js');
  writeFileSync(loader, '// mine');
  rmSync(join(game, 'src/easel/static-objects.js'));
  const needs = (await checkSceneNeeds(game, [MAIN]))!;
  const { outdated } = needs;
  expect(outdated.files).toContain('src/easel/static-objects.js');
  expect(outdated.changed).toEqual(['src/easel/load-scene.js']);
  expect(needs.without).toEqual([expect.stringContaining('static objects')]);
  expect(questionAboutNeeds(needs)).toMatchObject({
    detail: expect.stringContaining('• src/easel/load-scene.js') as string,
    buttons: ['Replace and Build', 'Build Without', 'Cancel'],
  });

  expect(await checkSceneNeeds(game, [])).toBeNull(); // that scene is not in the build
  write(MAIN, objects({ static: false, components: [{ type: 'camera', postProcessing: null }] }));
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull();
  write('public/prefabs/House.prefab.json', objects({ static: true }));
  expect(await checkSceneNeeds(game, [MAIN])).toEqual(needs);

  const camera = { type: 'camera', postProcessing: 'Night.postprocessing.json' };
  write(MAIN, objects({ components: [camera] }));
  const both = (await checkSceneNeeds(game, [MAIN]))!;
  expect(both.without).toEqual([
    expect.stringContaining('static objects'),
    expect.stringContaining('post-processing'),
  ]);
  expect(both.outdated).toEqual(outdated);

  const trashed: string[] = [];
  await updateGameFiles(game, outdated, (path) => {
    trashed.push(path);
    rmSync(path);
    return Promise.resolve();
  });
  expect(trashed).toEqual([loader]);
  expect(gameApi(game)).toBe(EASEL_API);
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull();

  writeFileSync(join(game, 'src/easel/api.json'), '{ "api": 7 }\n');
  write(MAIN, objects({ components: [{ type: 'anim', graph: 'Robot.animgraph.json' }] }));
  write('public/Robot.animgraph.json', { states: [{ name: 'Idle', clip: 'Idle.anim.glb' }] });
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull();
  for (const graph of [
    { states: [{ name: 'Move', blend: { x: null, clips: [] } }] },
    { layers: [{ name: 'Arms' }] },
  ]) {
    write('public/Robot.animgraph.json', graph);
    expect((await checkSceneNeeds(game, [MAIN]))?.without).toEqual([
      expect.stringContaining('layers or blend trees'),
    ]);
  }

  write('public/Robot.animgraph.json', { states: [{ name: 'Idle', clip: 'Idle.anim.glb' }] });
  write('public/anim-events.json', { clips: { 'Walk.anim.glb': [{ time: 0, name: 'step' }] } });
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull(); // the clip is not used
  write('public/anim-events.json', { clips: { 'Idle.anim.glb': [{ time: 0, name: 'look' }] } });
  expect((await checkSceneNeeds(game, [MAIN]))?.without).toEqual([
    expect.stringContaining('clips with events'),
  ]);

  writeFileSync(join(game, 'src/easel/api.json'), '{ "api": 8 }\n');
  write(MAIN, objects({ components: [{ type: 'screen' }] }));
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull();
  write(MAIN, objects({ components: [{ type: 'screen', space: 'overlay' }] }));
  expect((await checkSceneNeeds(game, [MAIN]))?.without).toEqual([
    expect.stringContaining('UI that covers the window'),
  ]);
  const text = { type: 'element', kind: 'text', outlineColor: [1, 0, 0, 1], shadowOffset: [0, 0] };
  write(MAIN, objects({ components: [text] }));
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull();
  write('public/font-settings.json', { fonts: { 'Title.ttf': { weight: 1 } } });
  const styles = [{ outlineThickness: 0.2 }, { shadowOffset: [0, -0.5] }, { autoSize: true }];
  for (const style of [
    ...styles,
    { letterSpacing: 0.1 },
    { shadowSoftness: 0.5 },
    { font: 'Title.ttf' },
  ]) {
    write(MAIN, objects({ components: [{ ...text, ...style }] }));
    expect((await checkSceneNeeds(game, [MAIN]))?.without).toEqual([
      expect.stringContaining('text with an outline'),
    ]);
  }
  const plain = { type: 'element', cornerRadius: [0, 0, 0, 0], borderColor: [1, 0, 0, 1] };
  write(MAIN, objects({ components: [plain] }));
  expect(await checkSceneNeeds(game, [MAIN])).toBeNull();
  const shapes = [{ cornerRadius: [0, 4, 0, 0] }, { borderWidth: 1 }, { gradient: 'vertical' }];
  for (const shape of shapes) {
    write(MAIN, objects({ components: [{ ...plain, ...shape }] }));
    expect((await checkSceneNeeds(game, [MAIN]))?.without).toEqual([
      expect.stringContaining('round corners'),
    ]);
  }
});
