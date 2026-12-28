import {
  GAME_SETTINGS_PATH,
  RESERVED_LAYERS,
  TICK_RATES,
  TRANSPARENT_SORTS,
  validImports,
  type GameSettings,
  type TransparentSort,
} from '../../../shared/game-settings';
import { assetUrl } from '../../../shared/asset-url';
import type { EaselBridge } from '../../../shared/ipc';
import { isPackageAsset } from '../../../shared/project';
import type { Editor } from '../core/editor';
import { chooseAsset, shortPath } from './asset-field';
import { h } from './dom';
import { nameOf } from './project-entries';
import { referenceButton } from './reference-button';
import { scriptList } from './script-order';
import { changeTracker, isSame, markChanged, movedItems, showRemoved } from './settings-changes';
import {
  savedTabsDialog,
  field,
  check,
  choice,
  button,
  addName,
  type SettingsTab,
} from './settings-dialog';

/** The controls of a tab, and how many changes they hold. */
type TabContent = Pick<SettingsTab, 'fields' | 'changes'>;

/**
 * Each tab is saved on its own, independently of scene undo. A tab works on its own draft, and
 * saving writes only its part of the settings over what is saved.
 */
export function openGameSettings(
  editor: Editor,
  bridge: Pick<EaselBridge, 'writeProjectFile'>,
): void {
  const { library } = editor;
  /** Which script groups are expanded, which stays when the tab is saved. */
  const openGroups = new Set<string>();

  const tab =
    (
      keys: readonly (keyof GameSettings)[],
      build: (draft: GameSettings, saved: GameSettings) => TabContent,
    ) =>
    (): SettingsTab => {
      const saved = structuredClone(library.game);
      const draft = structuredClone(saved);
      return {
        ...build(draft, saved),
        isOutdated: () => keys.some((key) => !isSame(library.game[key], saved[key])),
        save: async () => {
          const part = Object.fromEntries(keys.map((key) => [key, draft[key]]));
          // Not with changes from the Inspector that are not saved.
          const game: GameSettings = { ...library.savedGame, ...part };
          await bridge.writeProjectFile({
            path: GAME_SETTINGS_PATH,
            contents: JSON.stringify(game, null, 2) + '\n',
          });
          library.setGame(game, keys.includes('preload'));
        },
      };
    };

  savedTabsDialog('Game Settings', {
    'Display & Input': {
      icon: 'display',
      build: tab(
        [
          'width',
          'height',
          'resolution',
          'fillMode',
          'antialias',
          'maxPixelRatio',
          'graphics',
          'input',
        ],
        displayFields,
      ),
    },
    Physics: { icon: 'gravity', build: tab(['tickRate'], physicsFields) },
    Scripts: {
      icon: 'script',
      build: tab(['scriptOrder', 'scriptGroups', 'importMap'], (draft, saved) =>
        scriptFields(draft, saved, library.startupScripts, openGroups),
      ),
    },
    Loading: {
      icon: 'history',
      build: tab(['preload', 'loadingScreen'], (draft, saved) =>
        loadingFields(draft, saved, editor),
      ),
    },
    'Render Layers': { icon: 'layers', build: tab(['layers'], layerFields) },
    'Batch Groups': { icon: 'gameObject', build: tab(['batchGroups'], batchFields) },
    'App Icon': {
      icon: 'image',
      build: tab(['icon'], (draft, saved) => iconFields(draft, saved, editor)),
    },
  });
}

function displayFields(draft: GameSettings, saved: GameSettings): TabContent {
  const tracker = changeTracker();
  /** A field that shows the setting of the same name. */
  const setting = <K extends keyof GameSettings>(key: K, element: HTMLElement): HTMLElement =>
    tracker.field(element, () => !Object.is(draft[key], saved[key]));
  function number(name: string, key: 'width' | 'height' | 'maxPixelRatio'): HTMLElement {
    const limits =
      key === 'maxPixelRatio'
        ? { min: '0.1', max: '8', step: 'any' }
        : { min: '1', max: '16384', step: '1' };
    const input = h('input', { attrs: { type: 'number', required: '', ...limits } });
    input.value = String(draft[key]);
    input.addEventListener('input', () => {
      draft[key] = input.valueAsNumber;
    });
    return setting(key, field(name, input));
  }
  const devices = {
    keyboard: 'Keyboard',
    mouse: 'Mouse',
    touch: 'Touch',
    gamepads: 'Gamepads',
    elementInput: 'Element input',
  };
  const fields = [
    setting(
      'resolution',
      choice(
        'Resolution',
        draft.resolution,
        { auto: 'Auto', fixed: 'Fixed' },
        (v) => (draft.resolution = v),
      ),
    ),
    number('Width', 'width'),
    number('Height', 'height'),
    setting(
      'fillMode',
      choice(
        'Fill mode',
        draft.fillMode,
        { 'fill-window': 'Fill window', 'keep-aspect': 'Keep aspect', none: 'None' },
        (v) => (draft.fillMode = v),
      ),
    ),
    h('p', {
      text: 'Auto matches the displayed canvas. Width and height set the fixed resolution, aspect ratio or unscaled size.',
    }),
    setting(
      'graphics',
      choice(
        'Graphics',
        draft.graphics,
        { webgl2: 'WebGL2', webgpu: 'WebGPU (WebGL2 fallback)' },
        (v) => (draft.graphics = v),
      ),
    ),
    setting(
      'antialias',
      check('Anti-aliasing', draft.antialias, (v) => (draft.antialias = v)),
    ),
    number('Max pixel ratio', 'maxPixelRatio'),
    h('h3', { text: 'Input devices' }),
    ...(Object.keys(devices) as (keyof typeof devices)[]).map((key) =>
      tracker.field(
        check(devices[key], draft.input[key], (v) => (draft.input[key] = v)),
        () => draft.input[key] !== saved.input[key],
      ),
    ),
  ];
  return { fields, changes: () => tracker.count() };
}

function physicsFields(draft: GameSettings, saved: GameSettings): TabContent {
  const tracker = changeTracker();
  const names = Object.fromEntries(TICK_RATES.map((rate) => [rate, `${rate} steps per second`]));
  const rate = choice('Tick rate', String(draft.tickRate), names, (value) => {
    draft.tickRate = Number(value) as GameSettings['tickRate'];
  });
  const fields = [
    tracker.field(rate, () => draft.tickRate !== saved.tickRate),
    h('p', {
      text: 'How often physics runs, and with Multiplayer the rules and prediction of the game and its server. Movement is drawn smoothly in between.',
    }),
    h('p', {
      text: 'With 30, computers and servers have half as much to do, but fast objects pass through thin walls more easily. Turn on Continuous Detection for those, or make the walls thicker.',
    }),
  ];
  return { fields, changes: () => tracker.count() };
}

function scriptFields(
  draft: GameSettings,
  saved: GameSettings,
  scripts: string[],
  openGroups: Set<string>,
): TabContent {
  const list = scriptList(draft, saved, scripts, openGroups);
  const url = h('input', {
    attrs: {
      'aria-label': 'External script URL',
      placeholder: 'https://… or public/vendor/file.js',
    },
  });
  const add = button('Add', () => {
    const path = url.value.trim();
    url.setCustomValidity('');
    if (!(/^https?:\/\//.test(path) && URL.canParse(path)) && !/^public\/.+\.m?js$/.test(path)) {
      url.setCustomValidity('Enter an HTTP(S) URL or a public JavaScript path.');
      url.reportValidity();
      return;
    }
    url.value = '';
    list.add(path);
  });
  url.addEventListener('input', () =>
    url.setCustomValidity(url.value ? 'Click Add to include this script.' : ''),
  );
  url.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      add.click();
    }
  });

  const map = h('textarea', {
    attrs: { 'aria-label': 'Import map', rows: '6', spellcheck: 'false' },
  });
  map.value = JSON.stringify(draft.importMap.imports, null, 2);
  const savedMap = map.value;
  map.addEventListener('input', () => {
    map.setCustomValidity(
      'Enter a JSON object mapping names to HTTP(S) or root-relative URLs. The name playcanvas is reserved.',
    );
    try {
      const value: unknown = JSON.parse(map.value);
      if (validImports(value)) {
        draft.importMap.imports = value;
        map.setCustomValidity('');
      }
    } catch {
      /* still editing */
    }
  });
  /** What is typed counts even while it is not valid yet, so that it is not lost unasked. */
  const isMapChanged = (): boolean => {
    try {
      return !isSame(JSON.parse(map.value), saved.importMap.imports);
    } catch {
      return map.value !== savedMap;
    }
  };
  const mapHeading = h('h3', { text: 'Import map' });

  const fields = [
    h('p', {
      text: 'Scripts load from top to bottom. Drag them to change the order or to put them into a group. Helpers in src/scripts and public/scripts run automatically.',
    }),
    list.element,
    h('h3', { text: 'External script URL' }),
    h('div', { class: 'game-row' }, url, add),
    mapHeading,
    h('p', { text: 'Map module names to URLs, for example {"math": "/lib/math.mjs"}.' }),
    map,
  ];
  return { fields, changes: () => list.changes() + markChanged(mapHeading, isMapChanged()) };
}

function loadingFields(draft: GameSettings, saved: GameSettings, editor: Editor): TabContent {
  const { library } = editor;
  const tracker = changeTracker();
  const screen = draft.loadingScreen;
  const setting = (key: keyof typeof screen, element: HTMLElement): HTMLElement =>
    tracker.field(element, () => screen[key] !== saved.loadingScreen[key]);
  const text = (name: string, key: 'title' | 'background' | 'accent'): HTMLElement => {
    const input = h('input', { attrs: { type: key === 'title' ? 'text' : 'color' } });
    input.value = screen[key];
    input.addEventListener('input', () => (screen[key] = input.value));
    return setting(key, field(name, input));
  };
  const images = library
    .pathsOfType('texture')
    .filter((path) => /\.(avif|png|jpe?g|webp)$/i.test(path));
  const paths = [
    ...new Set([...draft.preload, ...library.assets.map((asset) => asset.path)]),
  ].sort();
  const preload = new Set(draft.preload);
  const savedPreload = new Set(saved.preload);
  const search = h('input', {
    attrs: { type: 'search', placeholder: 'Filter assets', 'aria-label': 'Filter assets' },
  });
  const list = h('div', { class: 'preload-assets' });
  for (const path of paths) {
    const row = check(path, preload.has(path), (value) => {
      if (value) preload.add(path);
      else preload.delete(path);
      draft.preload = [...preload];
    });
    list.append(tracker.field(row, () => preload.has(path) !== savedPreload.has(path)));
  }
  search.addEventListener('input', () => {
    for (const child of list.children)
      child.toggleAttribute(
        'hidden',
        !child.textContent.toLowerCase().includes(search.value.toLowerCase()),
      );
  });
  const fields = [
    h('p', {
      text: 'The loading screen covers the game while it starts. New projects draw it with these values in src/ui/screens/Loading.vue, which you can redesign.',
    }),
    text('Title', 'title'),
    setting(
      'image',
      imageField(editor, 'loading image', images, screen.image, (value) => (screen.image = value)),
    ),
    text('Background', 'background'),
    text('Progress color', 'accent'),
    h('h3', { text: 'Preload' }),
    h('p', {
      text: 'Load checked assets before scripts run. You can also set Preload in the Inspector.',
    }),
    search,
    list,
  ];
  return { fields, changes: () => tracker.count() };
}

function iconFields(draft: GameSettings, saved: GameSettings, editor: Editor): TabContent {
  const { library } = editor;
  const tracker = changeTracker();
  // What Electron can decode. Images of packages are not below the project's public folder.
  const images = library
    .pathsOfType('texture')
    .filter((path) => /\.(png|jpe?g)$/i.test(path) && !isPackageAsset(path));
  const preview = h('img', { class: 'game-icon-preview', attrs: { alt: 'App icon' } });
  const show = (): void => {
    preview.hidden = !draft.icon;
    if (draft.icon) preview.src = assetUrl(draft.icon, library.modifiedAt(draft.icon) ?? 0);
  };
  show();
  const image = imageField(editor, 'app icon', images, draft.icon, (value) => {
    draft.icon = value;
    show();
  });
  const fields = [
    h('p', {
      text: 'The icon of the game. It shows in the list of projects, and Build Game makes the favicon of the browser build from it. Choose a square PNG or JPEG of 256 pixels or more; import one in Project first. Other shapes are cropped to their middle.',
    }),
    tracker.field(image, () => draft.icon !== saved.icon),
    preview,
  ];
  return { fields, changes: () => tracker.count() };
}

/**
 * The field of an image, which is chosen in a window with the Project panel.
 * @param name What the image is for, as in the title of the window.
 * @param paths The images that can be chosen.
 */
function imageField(
  editor: Editor,
  name: string,
  paths: readonly string[],
  value: string,
  update: (value: string) => void,
): HTMLElement {
  const { button, show } = referenceButton('Image', 'Click to choose in a window');
  const options = [
    { value: '', label: 'None' },
    ...paths.map((path) => ({ value: path, label: path })),
  ];
  const draw = (): void => {
    if (!value) return show('None', 'circle', true);
    // One that cannot be chosen any more stays, as long as its file does.
    const exists = editor.library.pathsOfType('texture').includes(value);
    show(exists ? value : `Missing (${value})`, 'image', false, {
      shown: exists ? nameOf(shortPath(value)) : undefined,
      title: value,
    });
  };
  draw();
  button.addEventListener('click', () => {
    const assign = (chosen: string): void => {
      value = chosen;
      update(chosen);
      draw();
      // The dialog counts its changes again.
      button.dispatchEvent(new Event('change', { bubbles: true }));
    };
    void chooseAsset(editor, name, options, value, assign, false);
  });
  return field('Image', button);
}

function layerFields(draft: GameSettings, saved: GameSettings): TabContent {
  const { layers } = draft;
  const savedNames = saved.layers.map((layer) => layer.name);
  /** What the user moved, to mark that rather than what it passed. */
  const movedByUser = new Set<string>();
  const list = h('div');
  const removed = h('p', { class: 'removed-changes' });
  const labels = new Map<string, HTMLElement>();
  const draw = (): void => {
    labels.clear();
    list.replaceChildren(
      ...layers.map((layer, i) => {
        const move = (offset: number): void => {
          layers.splice(i, 1);
          if (offset) layers.splice(i + offset, 0, layer);
          movedByUser.add(layer.name);
          draw();
        };
        const up = button('↑', () => move(-1));
        const down = button('↓', () => move(1));
        up.disabled = i === 0;
        down.disabled = i === layers.length - 1;
        up.title = 'Move up';
        down.title = 'Move down';
        const sort = h('select', { attrs: { 'aria-label': layer.name + ' transparent sort' } });
        for (const mode of TRANSPARENT_SORTS) sort.add(new Option(mode, mode));
        sort.value = layer.transparentSort;
        sort.addEventListener(
          'change',
          () => (layer.transparentSort = sort.value as TransparentSort),
        );
        const label = h('span', { text: layer.name });
        labels.set(layer.name, label);
        return h(
          'div',
          { class: 'game-row' },
          label,
          sort,
          up,
          down,
          layer.name !== 'World' && button('Remove', () => move(0)),
        );
      }),
    );
  };
  draw();
  const add = addName(
    'Layer name',
    (name) => RESERVED_LAYERS.includes(name) || layers.some((l) => l.name === name),
    (name) => {
      layers.push({ name, transparentSort: 'back-to-front' });
      draw();
    },
  );
  const changes = (): number => {
    const names = layers.map((layer) => layer.name);
    const moved = movedItems(savedNames, names, movedByUser);
    let count = 0;
    for (const { name, transparentSort } of layers) {
      const was = saved.layers.find((layer) => layer.name === name);
      // A new layer is one change, one that was there can have moved and sort differently.
      const own = was
        ? Number(moved.has(name)) + Number(was.transparentSort !== transparentSort)
        : 1;
      markChanged(labels.get(name), own > 0);
      count += own;
    }
    const gone = savedNames.filter((name) => !names.includes(name));
    return count + showRemoved(removed, gone);
  };
  const fields = [
    h('p', {
      text: 'Layers draw from top to bottom. Choose how transparent meshes sort within each layer.',
    }),
    list,
    removed,
    add,
    h('p', {
      text: 'Use Layers in the Camera, Light and Mesh Renderer components to assign objects. Removing a layer leaves its assignments marked as missing.',
    }),
  ];
  return { fields, changes };
}

function batchFields(draft: GameSettings, saved: GameSettings): TabContent {
  const { batchGroups } = draft;
  const list = h('div');
  const removed = h('p', { class: 'removed-changes' });
  /** Marks and counts the changes of each group that is shown. */
  let rows: (() => number)[] = [];
  const draw = (): void => {
    rows = [];
    list.replaceChildren(
      ...batchGroups.map((group, i) => {
        const size = h('input', { attrs: { type: 'number', step: 'any', required: '' } });
        size.value = String(group.maxAabbSize);
        size.addEventListener('input', () => {
          group.maxAabbSize = size.valueAsNumber;
          size.setCustomValidity(group.maxAabbSize > 0 ? '' : 'Enter a positive size.');
        });
        const remove = button('Remove', () => {
          batchGroups.splice(i, 1);
          draw();
        });
        const legend = h('legend', { text: group.name });
        const dynamic = check('Dynamic', group.dynamic, (value) => (group.dynamic = value));
        const maxSize = field('Max size', size);
        rows.push(() => {
          const was = saved.batchGroups.find((g) => g.name === group.name);
          const isNew = markChanged(legend, !was);
          return (
            isNew +
            markChanged(dynamic.firstElementChild, !!was && was.dynamic !== group.dynamic) +
            markChanged(
              maxSize.firstElementChild,
              !!was && !Object.is(was.maxAabbSize, group.maxAabbSize),
            )
          );
        });
        return h('fieldset', {}, legend, dynamic, maxSize, remove);
      }),
    );
  };
  draw();
  const add = addName(
    'Batch group name',
    (name) => batchGroups.some((g) => g.name === name),
    (name) => {
      batchGroups.push({ name, dynamic: false, maxAabbSize: 100 });
      draw();
    },
  );
  const changes = (): number => {
    const gone = saved.batchGroups
      .map((group) => group.name)
      .filter((name) => !batchGroups.some((group) => group.name === name));
    return rows.reduce((sum, row) => sum + row(), 0) + showRemoved(removed, gone);
  };
  const fields = [
    h('p', {
      text: 'Assign a group in Mesh Renderer to combine compatible meshes with the same material and layers. Enable Dynamic for moving objects. Max size limits the combined bounds in scene units.',
    }),
    add,
    list,
    removed,
  ];
  return { fields, changes };
}
