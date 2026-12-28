import { h } from './dom';
import { startPointerDrag } from './pointer-drag';

/** Where the shares are remembered, for all projects. */
const SPLIT_KEY = 'easel.versions.split';

/** The part of the space that the list has, from 0 to 1: beside the details, and above them. */
type Shares = Partial<Record<'columns' | 'rows', number>>;

/**
 * The bar between the list and the details, which resizes both. It keeps the share that the list has
 * rather than its pixels, so both grow with the panel. The style sheet puts the details beside or
 * below the list, and has the limits and the shares of the start.
 */
export function versionSplitter(body: HTMLElement, side: HTMLElement): HTMLElement {
  const shares = readShares();
  const apply = (): void => {
    for (const axis of ['columns', 'rows'] as const) {
      const share = shares[axis];
      if (share !== undefined) body.style.setProperty(`--list-${axis}`, `${share * 100}%`);
    }
  };
  apply();

  const bar = h('div', {
    class: 'versions-splitter splitter splitter-x',
    attrs: { role: 'separator', 'aria-label': 'List and details' },
  });
  bar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const { width, height } = bar.getBoundingClientRect();
    const axis = width > height ? 'rows' : 'columns';
    const listSize = (): number => {
      const box = side.getBoundingClientRect();
      return axis === 'rows' ? box.height : box.width;
    };
    const total = axis === 'rows' ? body.clientHeight : body.clientWidth;
    if (total === 0) return;
    const place = (e: PointerEvent): number => (axis === 'rows' ? e.clientY : e.clientX);
    const initial = listSize();
    const start = place(event);
    let isMoved = false;
    const resize = (size: number): void => {
      shares[axis] = Math.max(0, Math.min(1, size / total));
      apply();
    };
    bar.classList.add('dragging');
    startPointerDrag(bar, event, {
      move(_dx, _dy, pointer) {
        isMoved = true;
        resize(initial + place(pointer) - start);
      },
      end() {
        bar.classList.remove('dragging');
        if (!isMoved) return;
        // Keep the size that the limits allowed, even if the pointer went past them.
        resize(listSize());
        saveShares(shares);
      },
    });
  });
  return bar;
}

function readShares(): Shares {
  const shares: Shares = {};
  try {
    const saved = JSON.parse(localStorage.getItem(SPLIT_KEY) ?? 'null') as Shares | null;
    for (const axis of ['columns', 'rows'] as const) {
      const share = saved?.[axis];
      if (typeof share === 'number' && share > 0 && share < 1) shares[axis] = share;
    }
  } catch {
    // Without it, the panel starts as it does the first time.
  }
  return shares;
}

function saveShares(shares: Shares): void {
  try {
    localStorage.setItem(SPLIT_KEY, JSON.stringify(shares));
  } catch {
    // It is only not remembered then.
  }
}
