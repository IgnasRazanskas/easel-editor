import {
  GAME_SETTINGS_PATH,
  RESERVED_LAYERS,
  TRANSPARENT_SORTS,
  validImports,
  type GameSettings,
  type TransparentSort,
} from '../../../shared/game-settings';
import type { EaselBridge } from '../../../shared/ipc';
import type { ProjectLibrary } from '../core/project-library';
import { h } from './dom';
import { reasonOf } from './reason-of';

/** A draft belongs to this dialog only. Save writes once, independently of scene undo. */
export function openGameSettings(
  library: ProjectLibrary,
  bridge: Pick<EaselBridge, 'writeProjectFile'>,
): void {
  const draft = structuredClone(library.game);
  const title = h('h2', { text: 'Game Settings' });
  const nav = h('nav');
  const pages = h('div', { class: 'game-pages' });
  function page(name: string, ...children: HTMLElement[]): void {
    const section = h('section', {}, h('h3', { text: name }), ...children);
    const tab = button(name, () => {
      for (const child of pages.children) child.toggleAttribute('hidden', child !== section);
      for (const child of nav.children) child.setAttribute('aria-pressed', String(child === tab));
    });
    nav.append(tab);
    pages.append(section);
  }
  page('Display & Input', ...displayFields(draft));
  page('Scripts', ...scriptFields(draft, library.startupScripts));
  page('Loading', ...loadingFields(draft, library));
  page('Render Layers', ...layerFields(draft));
  page('Batch Groups', ...batchFields(draft));
  nav.querySelector('button')?.click();

  const issue = h('span', { attrs: { role: 'alert' } });
  const save = h('button', { text: 'Save', attrs: { type: 'submit' } });
  const cancel = button('Cancel', () => dialog.close());
  const form = h('form', {}, title, nav, pages, h('footer', {}, issue, cancel, save));
  const dialog = h(
    'dialog',
    { class: 'game-settings', attrs: { 'aria-label': 'Game Settings' } },
    form,
  );
  form.addEventListener(
    'invalid',
    (e) => {
      if (!(e.target instanceof Element)) return;
      const index = [...pages.children].findIndex((section) => section.contains(e.target as Node));
      nav.querySelectorAll('button')[index]?.click();
    },
    true,
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    form.inert = true;
    void bridge
      .writeProjectFile({
        path: GAME_SETTINGS_PATH,
        contents: JSON.stringify(draft, null, 2) + '\n',
      })
      .then(
        () => {
          library.setGame(draft);
          dialog.close();
        },
        (error: unknown) => {
          form.inert = false;
          issue.textContent = reasonOf(error);
        },
      );
  });
  dialog.addEventListener('cancel', (e) => {
    if (form.inert) e.preventDefault();
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function button(text: string, action: () => void): HTMLButtonElement {
  const control = h('button', { text, attrs: { type: 'button' } });
  control.addEventListener('click', action);
  return control;
}

function field(name: string, control: HTMLElement): HTMLElement {
  return h('label', {}, h('span', { text: name }), control);
}

function check(name: string, value: boolean, update: (value: boolean) => void): HTMLElement {
  const input = h('input', { attrs: { type: 'checkbox' } });
  input.checked = value;
  input.addEventListener('change', () => update(input.checked));
  return field(name, input);
}

function choice<T extends string>(
  name: string,
  value: T,
  options: Record<T, string>,
  update: (value: T) => void,
): HTMLElement {
  const select = h('select');
  for (const key of Object.keys(options) as T[]) select.add(new Option(options[key], key));
  select.value = value;
  select.addEventListener('change', () => update(select.value as T));
  return field(name, select);
}

function displayFields(draft: GameSettings): HTMLElement[] {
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
    return field(name, input);
  }
  const devices = {
    keyboard: 'Keyboard',
    mouse: 'Mouse',
    touch: 'Touch',
    gamepads: 'Gamepads',
    elementInput: 'Element input',
  };
  return [
    choice(
      'Resolution',
      draft.resolution,
      { auto: 'Auto', fixed: 'Fixed' },
      (v) => (draft.resolution = v),
    ),
    number('Width', 'width'),
    number('Height', 'height'),
    choice(
      'Fill mode',
      draft.fillMode,
      { 'fill-window': 'Fill window', 'keep-aspect': 'Keep aspect', none: 'None' },
      (v) => (draft.fillMode = v),
    ),
    h('p', {
      text: 'Auto matches the displayed canvas. Width and height set the fixed resolution, aspect ratio or unscaled size.',
    }),
    choice(
      'Graphics',
      draft.graphics,
      { webgl2: 'WebGL2', webgpu: 'WebGPU (WebGL2 fallback)' },
      (v) => (draft.graphics = v),
    ),
    check('Anti-aliasing', draft.antialias, (v) => (draft.antialias = v)),
    number('Max pixel ratio', 'maxPixelRatio'),
    h('h3', { text: 'Input devices' }),
    ...(Object.keys(devices) as (keyof typeof devices)[]).map((key) =>
      check(devices[key], draft.input[key], (v) => (draft.input[key] = v)),
    ),
  ];
}

function scriptFields(draft: GameSettings, scripts: string[]): HTMLElement[] {
  const list = h('div');
  const paths = [...new Set([...draft.scriptOrder, ...scripts])];
  const draw = (): void => {
    list.replaceChildren(
      ...paths.map((path, i) => {
        const move = (offset: number): void => {
          paths.splice(i, 1);
          if (offset) paths.splice(i + offset, 0, path);
          draft.scriptOrder = paths;
          draw();
        };
        const up = button('↑', () => move(-1));
        const down = button('↓', () => move(1));
        up.disabled = i === 0;
        down.disabled = i === paths.length - 1;
        up.title = 'Move up';
        down.title = 'Move down';
        return h(
          'div',
          { class: 'game-row' },
          h('span', { text: path }),
          up,
          down,
          !scripts.includes(path) && button('Remove', () => move(0)),
        );
      }),
    );
  };
  draw();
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
    if (!paths.includes(path)) paths.push(path);
    draft.scriptOrder = paths;
    url.value = '';
    draw();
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
  return [
    h('p', {
      text: 'Scripts load from top to bottom. Helpers in src/scripts and public/scripts run automatically.',
    }),
    list,
    h('h3', { text: 'External script URL' }),
    h('div', { class: 'game-row' }, url, add),
    h('h3', { text: 'Import map' }),
    h('p', { text: 'Map module names to URLs, for example {"math": "/lib/math.mjs"}.' }),
    map,
  ];
}

function loadingFields(draft: GameSettings, library: ProjectLibrary): HTMLElement[] {
  const screen = draft.loadingScreen;
  const text = (name: string, key: 'title' | 'background' | 'accent'): HTMLElement => {
    const input = h('input', { attrs: { type: key === 'title' ? 'text' : 'color' } });
    input.value = screen[key];
    input.addEventListener('input', () => (screen[key] = input.value));
    return field(name, input);
  };
  const images = library
    .pathsOfType('texture')
    .filter((path) => /\.(avif|png|jpe?g|webp)$/i.test(path));
  const options = Object.fromEntries(images.map((path) => [path, path]));
  const paths = [
    ...new Set([...draft.preload, ...library.assets.map((asset) => asset.path)]),
  ].sort();
  const preload = new Set(draft.preload);
  const search = h('input', {
    attrs: { type: 'search', placeholder: 'Filter assets', 'aria-label': 'Filter assets' },
  });
  const list = h('div', { class: 'preload-assets' });
  for (const path of paths) {
    list.append(
      check(path, preload.has(path), (value) => {
        if (value) preload.add(path);
        else preload.delete(path);
        draft.preload = [...preload];
      }),
    );
  }
  search.addEventListener('input', () => {
    for (const child of list.children)
      child.toggleAttribute(
        'hidden',
        !child.textContent.toLowerCase().includes(search.value.toLowerCase()),
      );
  });
  return [
    text('Title', 'title'),
    choice('Image', screen.image, { '': 'None', ...options }, (value) => (screen.image = value)),
    text('Background', 'background'),
    text('Progress color', 'accent'),
    h('h3', { text: 'Preload' }),
    h('p', {
      text: 'Load checked assets before scripts run. You can also set Preload in the Inspector.',
    }),
    search,
    list,
  ];
}

function addName(
  label: string,
  taken: (name: string) => boolean,
  add: (name: string) => void,
): HTMLElement {
  const input = h('input', { attrs: { 'aria-label': label, placeholder: label } });
  const create = button('Add', () => {
    const name = input.value.trim();
    if (!name || taken(name)) {
      input.setCustomValidity('Choose a unique, non-empty name.');
      input.reportValidity();
      return;
    }
    input.setCustomValidity('');
    input.value = '';
    add(name);
  });
  input.addEventListener('input', () =>
    input.setCustomValidity(input.value ? 'Click Add to include this name.' : ''),
  );
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      create.click();
    }
  });
  return h('div', { class: 'game-row' }, input, create);
}

function layerFields({ layers }: GameSettings): HTMLElement[] {
  const list = h('div');
  const draw = (): void => {
    list.replaceChildren(
      ...layers.map((layer, i) => {
        const move = (offset: number): void => {
          layers.splice(i, 1);
          if (offset) layers.splice(i + offset, 0, layer);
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
        return h(
          'div',
          { class: 'game-row' },
          h('span', { text: layer.name }),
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
  return [
    h('p', {
      text: 'Layers draw from top to bottom. Choose how transparent meshes sort within each layer.',
    }),
    list,
    add,
    h('p', {
      text: 'Use Layers in the Camera, Light and Mesh Renderer components to assign objects. Removing a layer leaves its assignments marked as missing.',
    }),
  ];
}

function batchFields({ batchGroups }: GameSettings): HTMLElement[] {
  const list = h('div');
  const draw = (): void => {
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
        return h(
          'fieldset',
          {},
          h('legend', { text: group.name }),
          check('Dynamic', group.dynamic, (value) => (group.dynamic = value)),
          field('Max size', size),
          remove,
        );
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
  return [
    h('p', {
      text: 'Assign a group in Mesh Renderer to combine compatible meshes with the same material and layers. Enable Dynamic for moving objects. Max size limits the combined bounds in scene units.',
    }),
    add,
    list,
  ];
}
