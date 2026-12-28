import { assetUrl } from '../../../shared/asset-url';
import { parseSprite, spriteToJson, type SpriteFrame } from '../../../shared/sprites';
import { frame, gridFrames } from '../core/atlas';
import type { Editor } from '../core/editor';
import { uniqueName } from '../core/naming';
import { h } from './dom';
import { showNotification } from './notifications';
import { startPointerDrag } from './pointer-drag';
import { reasonOf } from './reason-of';
import { askToSave, closeButton } from './settings-dialog';
import './sprite-editor.css';

function button(text: string, action: () => void): HTMLButtonElement {
  const b = h('button', { text, attrs: { type: 'button' } });
  b.onclick = action;
  return b;
}

function number(value: number, change?: (n: number) => void): HTMLInputElement {
  const input = h('input', { attrs: { type: 'number', step: 'any', value: String(value) } });
  input.oninput = () => change?.(input.valueAsNumber);
  return input;
}

function field(label: string, control: HTMLElement): HTMLLabelElement {
  return h('label', {}, label, control);
}

/** Keep a draft until Apply, so the grid and all its fine adjustments form one undo step. */
export function editSprite(editor: Editor, path: string): void {
  const { library, history } = editor;
  const original = library.sprites.get(path);
  if (!original)
    return showNotification('Cannot edit this sprite. Check the JSON in the code editor.');
  const data = structuredClone({ ...original });
  const opened = JSON.stringify(data);
  const version = library.fileVersion(data.texture);
  const image = new Image();
  const canvas = h('canvas', { attrs: { 'aria-label': 'Atlas' } });
  const stage = h('div', { class: 'sprite-stage' }, canvas);
  const issue = h('span', { attrs: { role: 'alert' } });
  const fields = h('section');
  const select = h('select', { attrs: { 'aria-label': 'Frame' } });
  let index = 0;
  let scale = 1;
  let draft: SpriteFrame['rect'] | undefined;
  const current = () => data.frames[index]!;
  const mode = h(
    'select',
    {},
    ...(['simple', 'sliced', 'tiled'] as const).map((value) =>
      h('option', {
        text: value === 'simple' ? 'Simple' : value === 'sliced' ? '9-sliced' : '9-tiled',
        attrs: { value },
      }),
    ),
  );
  mode.value = data.mode;
  mode.onchange = () => {
    data.mode = mode.value as typeof data.mode;
  };
  const columns = number(1),
    rows = number(1);
  const size = h('span');
  const apply = button('Apply', () => {
    try {
      if (library.sprites.get(path) !== original || library.fileVersion(data.texture) !== version)
        throw new Error('The files changed. Reopen this sprite before editing.');
      const checked = parseSprite(spriteToJson(data));
      for (const {
        rect: [x, y, w, h],
        name,
      } of checked.frames) {
        if (x + w > image.naturalWidth || y + h > image.naturalHeight)
          throw new Error('Frame "' + name + '" extends beyond the texture.');
      }
      history.transact('Edit Sprite', () => library.sprites.change(path, checked, history));
      dialog.close();
    } catch (error) {
      issue.textContent = reasonOf(error);
    }
  });
  apply.className = 'primary';
  apply.disabled = true;
  /** Closes, unless there are changes that the user neither saves nor discards. */
  const leave = async (): Promise<void> => {
    if (dialog.querySelector('.settings-confirm')) return;
    if (JSON.stringify(data) === opened) return dialog.close();
    const answer = await askToSave(dialog, `Save the changes to ${path}?`, 'Save changes');
    if (answer === 'discard') dialog.close();
    // Saving is the same as Apply, so a draft that cannot be saved stays open and says why.
    else if (answer === 'save') apply.click();
  };
  const dialog = h(
    'dialog',
    { class: 'sprite-editor', attrs: { 'aria-label': 'Sprite Editor' } },
    h('header', {}, h('strong', { text: 'Sprite Editor' }), path, size),
    h(
      'main',
      {},
      stage,
      h('p', {
        text: 'Click to select · Drag to redraw · Shift-drag to add · Alt-click for pivot',
      }),
    ),
    h(
      'aside',
      {},
      field('Mode', mode),
      field(
        'Pixels per unit',
        number(data.pixelsPerUnit, (n) => {
          data.pixelsPerUnit = n;
        }),
      ),
      h('h3', { text: 'Slice a grid' }),
      h(
        'div',
        {},
        field('Columns', columns),
        field('Rows', rows),
        button('Replace frames', () => {
          if (!image.naturalWidth) return;
          try {
            data.frames = gridFrames(
              image.naturalWidth,
              image.naturalHeight,
              columns.valueAsNumber,
              rows.valueAsNumber,
            );
            choose(0);
          } catch (error) {
            issue.textContent = reasonOf(error);
          }
        }),
      ),
      h('h3', { text: 'Animation order' }),
      select,
      fields,
    ),
    h('footer', {}, issue, apply),
    closeButton(() => void leave()),
  );

  function choose(i: number): void {
    issue.textContent = '';
    index = i;
    const f = current();
    select.replaceChildren(
      ...data.frames.map((item, k) => h('option', { text: k + ' · ' + item.name })),
    );
    select.selectedIndex = i;
    const name = h('input', { attrs: { value: f.name } });
    name.oninput = () => {
      f.name = name.value;
      select.options[index]!.text = index + ' · ' + f.name;
    };
    const group = (title: string, labels: string[], values: number[]): HTMLElement =>
      h(
        'section',
        {},
        h('h3', { text: title }),
        h(
          'div',
          {},
          ...labels.map((label, j) =>
            field(
              label,
              number(values[j]!, (n) => {
                values[j] = n;
                draw();
              }),
            ),
          ),
        ),
      );
    const move = (to: number): void => {
      data.frames.splice(index, 1);
      data.frames.splice(to, 0, f);
      choose(to);
    };
    const earlier = button('Earlier', () => move(index - 1));
    const later = button('Later', () => move(index + 1));
    const remove = button('Remove', () => {
      data.frames.splice(index, 1);
      choose(Math.min(index, data.frames.length - 1));
    });
    earlier.disabled = i === 0;
    later.disabled = i === data.frames.length - 1;
    remove.disabled = data.frames.length === 1;
    fields.replaceChildren(
      h('div', {}, earlier, later, remove),
      field('Name', name),
      group('Rectangle · px', ['X', 'Y', 'Width', 'Height'], f.rect),
      group('Pivot', ['Pivot X', 'Pivot Y'], f.pivot),
      group('9-slice borders · px', ['Left', 'Bottom', 'Right', 'Top'], f.border),
    );
    draw();
  }

  function draw(): void {
    const w = image.naturalWidth,
      h = image.naturalHeight;
    if (!w) return;
    scale = Math.min(stage.clientWidth / w, stage.clientHeight / h);
    if (!scale) return;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    function outline([x, y, width, height]: SpriteFrame['rect'], color: string): void {
      ctx.strokeStyle = color;
      ctx.strokeRect(x * scale, (h - y - height) * scale, width * scale, height * scale);
    }
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 3;
    for (const f of data.frames) outline(f.rect, '#fff9');
    const {
      rect,
      pivot,
      border: [l, b, r, t],
    } = current();
    const [x, y, width, height] = rect;
    ctx.lineWidth = 2;
    outline(rect, '#5ac8ff');
    if (draft) return outline(draft, '#ffcb63');
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    outline([x + l, y, width - l - r, height], '#83ffaf');
    outline([x, y + b, width, height - t - b], '#83ffaf');
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffcb63';
    ctx.beginPath();
    ctx.arc((x + pivot[0] * width) * scale, (h - y - pivot[1] * height) * scale, 5, 0, 2 * Math.PI);
    ctx.fill();
  }

  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const box = canvas.getBoundingClientRect();
    const point = (event: PointerEvent): [number, number] => [
      Math.max(0, Math.min(image.naturalWidth, (event.clientX - box.left) / scale)),
      Math.max(0, Math.min(image.naturalHeight, (box.bottom - event.clientY) / scale)),
    ];
    const [x, y] = point(e);
    const inside = ([l, b, w, h]: SpriteFrame['rect']) =>
      x >= l && y >= b && x <= l + w && y <= b + h;
    if (e.altKey && inside(current().rect)) {
      const [l, b, w, h] = current().rect;
      current().pivot = [(x - l) / w, (y - b) / h].map((n) =>
        Number(n.toFixed(4)),
      ) as SpriteFrame['pivot'];
      choose(index);
      return;
    }
    startPointerDrag(canvas, e, {
      move: (_dx, _dy, event) => {
        const [u, v] = point(event).map(Math.round) as [number, number];
        const a = Math.round(x),
          b = Math.round(y);
        draft =
          a !== u && b !== v
            ? [Math.min(a, u), Math.min(b, v), Math.abs(u - a), Math.abs(v - b)]
            : undefined;
        draw();
      },
      end: () => {
        const rect = draft;
        draft = undefined;
        if (!rect) {
          const hit = data.frames.findLastIndex((f) => inside(f.rect));
          if (hit !== -1) choose(hit);
        } else if (e.shiftKey) {
          data.frames.push(
            frame(
              uniqueName(
                'Frame',
                data.frames.map((f) => f.name),
              ),
              rect,
            ),
          );
          choose(data.frames.length - 1);
        } else {
          current().rect = rect;
          choose(index);
        }
      },
    });
  };
  select.onchange = () => choose(select.selectedIndex);
  image.onload = () => {
    size.textContent = image.naturalWidth + ' × ' + image.naturalHeight;
    apply.disabled = false;
    draw();
  };
  image.onerror = () => {
    issue.textContent = 'Cannot read ' + data.texture;
  };
  image.src = assetUrl(data.texture, version ?? 0);
  const observer = new ResizeObserver(draw);
  observer.observe(stage);
  // Escape is taken as a key press, because a browser does not let it be refused twice in a row.
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    void leave();
  };
  window.addEventListener('keydown', escape);
  dialog.addEventListener('cancel', (e) => {
    if (e.target !== dialog) return;
    e.preventDefault();
    void leave();
  });
  dialog.onclose = () => {
    window.removeEventListener('keydown', escape);
    observer.disconnect();
    dialog.remove();
  };
  choose(0);
  document.body.append(dialog);
  dialog.showModal();
}
