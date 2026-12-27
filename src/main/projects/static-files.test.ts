import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { createProject } from './create-project';
import { updateGameFiles } from './game-files';
import { useTestComputer } from './packages.test-helpers';
import { checkStaticFiles, questionAboutStatic } from './static-files';
import { gameApi } from './template/easel-packages.mjs';

const computer = useTestComputer();
const MAIN = 'public/scenes/Main.scene.json';

it('offers newer files of Easel to a game with static objects that would ignore them', async () => {
  const game = join(computer().root, 'game');
  await createProject(game);
  const write = (path: string, data: object): void => {
    mkdirSync(dirname(join(game, path)), { recursive: true });
    writeFileSync(join(game, path), JSON.stringify(data));
  };
  const objects = (fields: object): object => ({ objects: [{ id: 'a', name: 'A', ...fields }] });
  write(MAIN, objects({ static: true }));
  expect(await checkStaticFiles(game, [MAIN])).toBeNull(); // it is new enough

  writeFileSync(join(game, 'src/easel/api.json'), '{ "api": 4 }\n'); // as Easel wrote it
  const loader = join(game, 'src/easel/load-scene.js');
  writeFileSync(loader, '// mine');
  rmSync(join(game, 'src/easel/static-objects.js'));
  const outdated = (await checkStaticFiles(game, [MAIN]))!;
  expect(outdated.files).toContain('src/easel/static-objects.js');
  expect(outdated.changed).toEqual(['src/easel/load-scene.js']);
  expect(questionAboutStatic(outdated)).toMatchObject({
    detail: expect.stringContaining('• src/easel/load-scene.js') as string,
    buttons: ['Replace and Build', 'Build Without', 'Cancel'],
  });

  expect(await checkStaticFiles(game, [])).toBeNull(); // that scene is not in the build
  write(MAIN, objects({ static: false }));
  expect(await checkStaticFiles(game, [MAIN])).toBeNull();
  write('public/prefabs/House.prefab.json', objects({ static: true }));
  expect(await checkStaticFiles(game, [MAIN])).toEqual(outdated);

  const trashed: string[] = [];
  await updateGameFiles(game, outdated, (path) => {
    trashed.push(path);
    rmSync(path);
    return Promise.resolve();
  });
  expect(trashed).toEqual([loader]);
  expect(gameApi(game)).toBe(6);
  expect(await checkStaticFiles(game, [MAIN])).toBeNull();
});
