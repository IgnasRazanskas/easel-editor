import { startPointerDrag } from '../ui/pointer-drag';
import type { ViewAngle } from './camera-math';
import {
  alignedAngle,
  ARMS,
  coneOutline,
  cubeFaces,
  project,
  viewAxes,
  type Point,
} from './view-gizmo-geometry';

/** What the gizmo asks of the editor camera. */
export interface ViewGizmoActions {
  /** Turn the view to look from one side. */
  align(angle: ViewAngle): void;
  /** Switch between perspective and orthographic. */
  toggleProjection(): void;
  /** Go back to the default angle, in perspective. */
  reset(): void;
  /** Turn the view around its pivot, by a drag of this many pixels. */
  orbit(dx: number, dy: number): void;
}

/** Width and height of the drawing, in CSS pixels. */
export const VIEW_GIZMO_SIZE = 110;
const CENTRE = VIEW_GIZMO_SIZE / 2;
const CUBE_HALF = 10;
const CONE = { tip: 15, base: 40, radius: 8 };
const LETTER_DISTANCE = 49;
/** Arms that point more than this at the viewer fade out, so they do not hide the cube. */
const FADE_FROM = 0.9;
const DRAG_TOLERANCE_PX = 3;

const NAMES: Record<ViewAngle, string> = {
  top: 'Top',
  bottom: 'Bottom',
  front: 'Front',
  back: 'Back',
  left: 'Left',
  right: 'Right',
};

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] =>
  document.createElementNS(SVG, tag);

type Part = ViewAngle | 'cube' | 'label';

interface ArmShapes {
  group: SVGGElement;
  cone: SVGPolygonElement;
  letter: SVGTextElement | null;
}

/**
 * The view gizmo in the top right corner of the scene view, like Unity's: a cube with a cone along
 * each axis. Clicking a cone looks at the scene from that side, clicking the cube or the label under
 * it switches between perspective and orthographic, and dragging it orbits.
 */
export class ViewGizmo {
  readonly element: HTMLElement;
  private readonly drawing: SVGSVGElement;
  private readonly scene: SVGGElement;
  private readonly cube: SVGGElement;
  private readonly cubeTitle = svg('title');
  private readonly faces: SVGPolygonElement[] = [];
  private readonly arms = new Map<ViewAngle, ArmShapes>();
  private readonly label: HTMLButtonElement;
  private shown = '';

  constructor(
    container: HTMLElement,
    private readonly actions: ViewGizmoActions,
  ) {
    this.drawing = svg('svg');
    this.drawing.classList.add('view-gizmo-drawing');
    this.drawing.setAttribute('width', String(VIEW_GIZMO_SIZE));
    this.drawing.setAttribute('height', String(VIEW_GIZMO_SIZE));
    this.drawing.setAttribute('viewBox', `0 0 ${VIEW_GIZMO_SIZE} ${VIEW_GIZMO_SIZE}`);
    this.scene = svg('g');
    this.scene.setAttribute('transform', `translate(${CENTRE} ${CENTRE})`);
    this.drawing.appendChild(this.scene);

    this.cube = svg('g');
    this.cube.classList.add('view-gizmo-cube');
    this.cube.setAttribute('data-part', 'cube');
    this.cube.appendChild(this.cubeTitle);
    for (let i = 0; i < 3; i++) {
      // A cube shows at most three sides at once.
      const face = svg('polygon');
      this.faces.push(face);
      this.cube.appendChild(face);
    }

    for (const arm of ARMS) {
      const group = svg('g');
      group.classList.add('view-gizmo-arm', arm.label ? arm.label.toLowerCase() : 'negative');
      group.setAttribute('data-part', arm.angle);
      const title = svg('title');
      title.textContent = `${NAMES[arm.angle]}: look from the ${axisName(arm.direction)} side`;
      const cone = svg('polygon');
      cone.classList.add('view-gizmo-cone');
      group.append(title, cone);
      let letter: SVGTextElement | null = null;
      if (arm.label) {
        letter = svg('text');
        letter.classList.add('view-gizmo-letter');
        letter.textContent = arm.label;
        group.appendChild(letter);
      }
      this.arms.set(arm.angle, { group, cone, letter });
    }

    this.label = document.createElement('button');
    this.label.type = 'button';
    this.label.className = 'view-gizmo-label';
    this.label.setAttribute('data-part', 'label');
    // The pointer is handled on pointerdown; this is Enter or Space on the focused label.
    this.label.addEventListener('click', (e) => {
      if (e.detail === 0) this.actions.toggleProjection();
    });

    this.element = document.createElement('div');
    this.element.className = 'view-gizmo';
    this.element.append(this.drawing, this.label);
    this.element.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    container.appendChild(this.element);
  }

  /** Draws the gizmo for a camera turned by yaw and pitch. Does nothing if nothing changed. */
  update(yaw: number, pitch: number, orthographic: boolean): void {
    const key = `${yaw.toFixed(3)} ${pitch.toFixed(3)} ${orthographic}`;
    if (key === this.shown) return;
    this.shown = key;
    const axes = viewAxes(yaw, pitch);

    // Back to front: arms behind the cube, the cube, then the arms in front of it.
    const layers: { depth: number; node: SVGElement }[] = [{ depth: 0, node: this.cube }];
    for (const arm of ARMS) {
      const shapes = this.arms.get(arm.angle)!;
      const { depth } = project(axes, arm.direction);
      shapes.cone.setAttribute('points', pointsAttr(coneOutline(axes, arm.direction, CONE)));
      if (shapes.letter) {
        const [x, y, z] = arm.direction;
        const at = project(axes, [x * LETTER_DISTANCE, y * LETTER_DISTANCE, z * LETTER_DISTANCE]);
        shapes.letter.setAttribute('x', at.x.toFixed(2));
        shapes.letter.setAttribute('y', at.y.toFixed(2));
      }
      const opacity = Math.max(0, Math.min(1, (1 - depth) / (1 - FADE_FROM)));
      shapes.group.style.opacity = opacity.toFixed(3);
      shapes.group.classList.toggle('hidden', opacity < 0.25);
      layers.push({ depth, node: shapes.group });
    }
    for (const { node } of layers.sort((a, b) => a.depth - b.depth)) this.scene.appendChild(node);

    const faces = cubeFaces(axes, CUBE_HALF);
    this.faces.forEach((polygon, i) => {
      const face = faces[i];
      polygon.style.display = face ? '' : 'none';
      if (!face) return;
      polygon.setAttribute('points', pointsAttr(face.points));
      // Sides that face the viewer are lit more, so the cube reads as solid.
      const light = Math.round(150 + 80 * face.facing);
      polygon.style.fill = `rgb(${light} ${light} ${light + 4})`;
    });

    const projection = orthographic ? 'Iso' : 'Persp';
    const angle = alignedAngle(yaw, pitch);
    this.label.textContent = angle ? `${NAMES[angle]} · ${projection}` : projection;
    const next = orthographic ? 'perspective' : 'orthographic';
    this.label.title = `Switch to ${next}`;
    this.cubeTitle.textContent = `Switch to ${next}. Shift+click: back to the default angle`;
  }

  dispose(): void {
    this.element.remove();
  }

  private onPointerDown(e: PointerEvent): void {
    const target = e.target instanceof Element ? e.target.closest('[data-part]') : null;
    const part = target?.getAttribute('data-part') as Part | null | undefined;
    // Other buttons and Alt+drag go on to the scene view, to look around, pan or orbit as usual.
    if (!part || e.button !== 0 || e.altKey) return;
    // Not a click on the scene: no selection, no box.
    e.stopPropagation();
    e.preventDefault();
    const shift = e.shiftKey;
    let moved = 0;
    let orbiting = false;
    startPointerDrag(this.element, e, {
      move: (dx, dy) => {
        moved += Math.hypot(dx, dy);
        if (!orbiting && moved <= DRAG_TOLERANCE_PX) return;
        orbiting = true;
        this.actions.orbit(dx, dy);
      },
      end: () => {
        if (!orbiting) this.click(part, shift);
      },
    });
  }

  private click(part: Part, shift: boolean): void {
    if (part === 'cube' && shift) this.actions.reset();
    else if (part === 'cube' || part === 'label') this.actions.toggleProjection();
    else this.actions.align(part);
  }
}

const pointsAttr = (points: readonly Point[]): string =>
  points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

function axisName(direction: readonly number[]): string {
  const index = direction.findIndex((n) => n !== 0);
  return `${direction[index]! > 0 ? '+' : '-'}${'XYZ'[index]}`;
}
