// @vitest-environment jsdom
import {
  Application,
  Asset,
  Entity,
  NullGraphicsDevice,
  type AppBase,
  type StandardMaterial,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

interface Game {
  app: AppBase;
  live: { update: (scene: object) => Promise<void> };
  onChange: () => void;
  setPaused: (isPaused: boolean) => void;
}
interface Runtime {
  EditorLink: new (options: {
    id: string;
    url: string;
    listen: (event: string, listener: (data: object) => void) => void;
  }) => { start: (game: Game) => Promise<void> };
  reportMouseLock: (link: { id: string; send: (event: string, data: object) => void }) => void;
  EditorControls: new (options: {
    id: string;
    paused: boolean;
    listen: (event: string, listener: (data: object) => void) => void;
    send: (event: string, data: object) => void;
  }) => {
    start: (game: {
      setPaused: (isPaused: boolean) => void;
      step: () => void;
      onChange?: () => void;
      view?: { answer: (request: { watch: string[] }) => Promise<object> };
    }) => void;
  };
  followPackages: (
    options: { packagesUrl: string; listen: (event: string, listener: () => void) => void },
    onState: (state: object) => void,
  ) => Promise<void>;
  sendMessages: (
    gameConsole: { onMessage: (listener: (message: object) => void) => void },
    options: { id: string; send: (event: string, data: object) => void },
  ) => void;
}
interface LinkModule {
  createFileLinks: (options: {
    id: string;
    listen: (event: string, listener: (data: object) => void) => void;
    send: (event: string, data: object) => void;
  }) => {
    locate: (messages: { text: string; frames: object[] }[]) => Promise<object[]>;
    open: (place: object) => void;
  };
}
interface Loader {
  projectAssets: (app: AppBase) => { load: (path: string) => Promise<{ resource: unknown }> };
}

const [runtime] = Object.values(
  import.meta.glob<Runtime & LinkModule>('./editor-link.js', { eager: true }),
);
const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-assets.js', { eager: true }),
);

let app: AppBase;
/** What the server has now. */
let files: Record<string, object>;
let send: (event: string, data: object) => void;
let shown: object[];
let game: Game;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  files = { '/state': { scene: { version: 1 } } };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(new Response(JSON.stringify(files[url] ?? {}), { status: 200 })),
    ),
  );
  shown = [];
  const update = async (scene: object): Promise<void> => {
    await Promise.resolve();
    shown.push(scene);
  };
  game = { app, live: { update }, onChange: vi.fn(), setPaused: vi.fn() };
});

afterEach(() => {
  app.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function connect(): InstanceType<Runtime['EditorLink']> {
  const listeners = new Map<string, (data: object) => void>();
  send = (event, data) => listeners.get(event)?.(data);
  return new runtime!.EditorLink({
    id: 'a',
    url: '/state',
    listen: (event, listener) => void listeners.set(event, listener),
  });
}

it('shows what changed while the game was loading, and then every change to this game', async () => {
  const link = connect();
  send('easel:play', { id: 'a' });
  expect(fetch).not.toHaveBeenCalled();
  await link.start(game);
  expect(shown).toEqual([{ version: 1 }]);

  files['/state'] = { scene: { version: 2 } };
  send('easel:play', { id: 'b' });
  expect(fetch).toHaveBeenCalledTimes(1);
  send('easel:play', { id: 'a' });
  // These come before the last one is done, so asking once more is enough.
  send('easel:play', { id: 'a' });
  send('easel:play', { id: 'a' });
  await expect.poll(() => shown.length).toBe(3);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(shown.at(-1)).toEqual({ version: 2 });
  expect(game.onChange).toHaveBeenCalledTimes(3);
});

it('sends messages together, and drops logs before errors when there are too many', () => {
  vi.useFakeTimers();
  try {
    let print: (message: object) => void = () => undefined;
    const sent: { id: string; messages: { type: string; text: string; count: number }[] }[] = [];
    runtime!.sendMessages(
      { onMessage: (listener) => (print = listener) },
      { id: 'a', send: (_event, data) => void sent.push(data as (typeof sent)[number]) },
    );
    const message = { source: null, time: 1, frames: [] };
    print({ ...message, type: 'error', text: 'bad' });
    print({ ...message, type: 'error', text: 'bad', time: 2 });
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([
      { id: 'a', messages: [{ ...message, type: 'error', text: 'bad', time: 2, count: 2 }] },
    ]);

    print({ ...message, type: 'error', text: 'first' });
    for (let i = 0; i < 500; i++) print({ ...message, type: 'log', text: String(i) });
    vi.advanceTimersByTime(1000);
    const { messages } = sent[1]!;
    expect(messages).toHaveLength(200);
    expect(messages[0]!.text).toBe('first');
    expect(messages.at(-1)!.text).toBe('499');
  } finally {
    vi.useRealTimers();
  }
});

it('sends the same message from another place apart', () => {
  vi.useFakeTimers();
  try {
    let print: (message: object) => void = () => undefined;
    const send = vi.fn();
    runtime!.sendMessages({ onMessage: (listener) => (print = listener) }, { id: 'a', send });
    const from = (line: number) => ({
      ...{ type: 'log', text: 'x', source: null, time: 1 },
      frames: [{ path: '/a.ts', line, column: 1 }],
    });
    for (const line of [1, 1, 2]) print(from(line));
    vi.advanceTimersByTime(1000);
    const [, data] = send.mock.calls[0] as [string, { messages: { count: number }[] }];
    expect(data.messages.map(({ count }) => count)).toEqual([2, 1]);
  } finally {
    vi.useRealTimers();
  }
});

it('asks for each place once, until the code changes', async () => {
  const listeners = new Map<string, (data: object) => void>();
  const send = vi.fn((event: string, data: object) => {
    const { request, messages } = data as { request: number; messages: { frames: object[] }[] };
    if (event !== 'easel:locate') return;
    listeners.get('easel:located')!({ request, messages: messages.map(({ frames }) => frames) });
  });
  const listen = (event: string, listener: (data: object) => void) =>
    void listeners.set(event, listener);
  const links = runtime!.createFileLinks({ id: 'a', listen, send });
  const [one, two] = [[{ line: 1 }], [{ line: 2 }]];
  const messages = [
    { text: 'a', frames: one },
    { text: 'b', frames: one },
    { text: 'c', frames: two },
  ];
  expect(await links.locate(messages)).toEqual([one, one, two]);
  expect(await links.locate(messages)).toEqual([one, one, two]);
  expect(send).toHaveBeenCalledTimes(1);
  listeners.get('vite:afterUpdate')!({});
  await links.locate(messages);
  expect(send).toHaveBeenCalledTimes(2);

  links.open({ path: 'src/a.ts', line: 3, column: 4, name: 'f' });
  const place = { id: 'a', path: 'src/a.ts', line: 3, column: 4 };
  expect(send).toHaveBeenLastCalledWith('easel:open', place);
});

it('pauses before a change and goes on after it', async () => {
  const steps: unknown[] = [];
  game.setPaused = (isPaused) => steps.push(isPaused);
  game.live.update = (scene) => Promise.resolve(void steps.push(scene));
  files['/state'] = { paused: true, scene: { version: 1 } };
  await connect().start(game);
  files['/state'] = { paused: false, scene: { version: 2 } };
  send('easel:play', { id: 'a' });
  await expect.poll(() => steps).toEqual([true, { version: 1 }, { version: 2 }, false]);
});

it('goes on after a change that fails', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await connect().start(game);
  const { update } = game.live;
  game.live.update = () => Promise.reject(new Error('broken'));
  send('easel:play', { id: 'a' });
  await expect.poll(() => error.mock.calls.length).toBe(1);
  game.live.update = update;
  send('easel:play', { id: 'a' });
  await expect.poll(() => shown.length).toBe(2);
});

it('pauses and steps the game of Play in Editor, also when asked to while it loads', () => {
  const listeners = new Map<string, (data: object) => void>();
  const controls = new runtime!.EditorControls({
    id: 'a',
    paused: false,
    listen: (event, listener) => void listeners.set(event, listener),
    send: vi.fn(),
  });
  const setPaused = vi.fn();
  const step = vi.fn();
  listeners.get('easel:play')!({ id: 'b', paused: true });
  listeners.get('easel:play')!({ id: 'a', paused: true });
  listeners.get('easel:step')!({ id: 'a' });
  controls.start({ setPaused, step });
  expect(setPaused.mock.calls).toEqual([[true]]);
  expect(step).not.toHaveBeenCalled();

  listeners.get('easel:step')!({ id: 'b' });
  listeners.get('easel:step')!({ id: 'a' });
  expect(step).toHaveBeenCalledTimes(1);
  listeners.get('easel:play')!({ id: 'a', paused: false });
  expect(setPaused).toHaveBeenLastCalledWith(false);
  listeners.get('easel:step')!({ id: 'a' });
  expect(step).toHaveBeenCalledTimes(1);
});

it('tells the editor when the game of Play in Editor locks the mouse and lets go of it', () => {
  const send = vi.fn();
  const change = (element: Element | null): void => {
    Object.defineProperty(document, 'pointerLockElement', { value: element, configurable: true });
    document.dispatchEvent(new Event('pointerlockchange'));
  };
  runtime!.reportMouseLock({ id: 'a', send });
  change(document.body);
  change(null);
  Reflect.deleteProperty(document, 'pointerLockElement');
  expect(send.mock.calls).toEqual(
    [false, true, false].map((isLocked) => ['easel:mouse-lock', { id: 'a', isLocked }]),
  );
});

it('tells the editor when the game of Play in Editor is there, and answers what it asks', async () => {
  const listeners = new Map<string, (data: object) => void>();
  const sent: { session: string; reply?: object }[] = [];
  const controls = new runtime!.EditorControls({
    id: 'a',
    paused: false,
    listen: (event, listener) => void listeners.set(event, listener),
    send: (event, data) => {
      expect(event).toBe('easel:live');
      sent.push(data as { session: string });
    },
  });
  const onChange = vi.fn();
  const answer = vi.fn((request: { watch: string[] }) =>
    request.watch.includes('broken')
      ? Promise.reject(new Error('broken'))
      : Promise.resolve({ name: request.watch[0] }),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  controls.start({ setPaused: vi.fn(), step: vi.fn(), onChange, view: { answer } });
  const { session } = sent[0]!;
  expect(sent).toEqual([{ id: 'a', session }]);

  const ask = listeners.get('easel:live')!;
  ask({ id: 'b', session, watch: ['other game'] });
  ask({ id: 'a', session: 'before the page loaded again', watch: ['old'] });
  ask({ id: 'a', session, watch: ['broken'] });
  ask({ id: 'a', session, watch: ['one'], edits: {} });
  await vi.waitFor(() => expect(sent).toHaveLength(3));
  // Without an answer, the editor would wait for one forever.
  expect(sent[1]).toMatchObject({ session, reply: { objects: [], removed: [] } });
  expect(sent[2]).toMatchObject({ session, reply: { name: 'one' } });
  expect(answer).toHaveBeenCalledTimes(2);
  expect(onChange).toHaveBeenCalledTimes(1);
});

it('changes materials that the game uses in place', async () => {
  files['/Red.material.json'] = { color: [1, 0, 0] };
  const asset = await loader!.projectAssets(app).load('Red.material.json');
  const material = asset.resource as StandardMaterial;
  await connect().start(game);
  files['/Red.material.json'] = { color: [0, 0, 1], metalness: 1 };
  send('easel:asset', { path: 'Red.material.json' });
  send('easel:asset', { path: 'Unused.material.json' });
  await expect.poll(() => material.diffuse.b).toBe(1);
  expect(asset.resource).toBe(material);
  expect(material.diffuse.r).toBe(0);
  expect(material.metalness).toBe(1);
  expect(app.assets.find('Unused.material.json')).toBeNull();
});

it('shows a changed profile on the cameras that have it, without what scripts changed', async () => {
  const profile = (intensity: number): object => ({ bloom: { enabled: true, intensity } });
  const asset = new Asset('Night.postprocessing.json', 'json', {
    url: '/Night.postprocessing.json',
  });
  asset.resource = profile(0.2);
  asset.loaded = true;
  app.assets.add(asset);
  const [camera, other] = [0, 1].map(() => {
    const entity = new Entity();
    entity.addComponent('camera');
    app.root.addChild(entity);
    return entity.camera!;
  });
  camera!.postProcessing.use(asset.resource as object);
  camera!.postProcessing.set({ bloom: { size: 3 }, vignette: { enabled: true } });
  expect(camera!.postProcessing.settings.bloom).toMatchObject({ intensity: 0.2, size: 3 });
  await connect().start(game);
  files['/Night.postprocessing.json'] = profile(0.9);
  send('easel:asset', { path: 'Night.postprocessing.json' });
  await expect.poll(() => camera!.postProcessing.settings.bloom.intensity).toBe(0.9);
  expect(camera!.postProcessing.settings.bloom.size).toBe(7);
  expect(camera!.postProcessing.settings.vignette.enabled).toBe(false);
  expect(other!.postProcessing.profile).toBeNull();
});

it('follows packages, and says once the game need not wait for them anymore', async () => {
  const states: object[] = [];
  let isSettled = false;
  files['/packages'] = { waiting: 'Baking…' };
  const listeners = new Map<string, () => void>();
  const listen = (event: string, listener: () => void) => void listeners.set(event, listener);
  void runtime!
    .followPackages({ packagesUrl: '/packages', listen }, (state) => states.push(state))
    .then(() => (isSettled = true));
  await expect.poll(() => states).toEqual([{ waiting: 'Baking…' }]);
  expect(isSettled).toBe(false);

  files['/packages'] = { waiting: null };
  listeners.get('easel:packages')!();
  await expect.poll(() => isSettled).toBe(true);
  files['/packages'] = { waiting: 'Again…' };
  listeners.get('easel:packages')!();
  await expect.poll(() => states.at(-1)).toEqual({ waiting: 'Again…' });
  files['/packages'] = { waiting: null }; // so it does not ask anymore
  listeners.get('easel:packages')!();
});
