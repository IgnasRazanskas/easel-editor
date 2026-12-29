import type {
  AppBase,
  Asset,
  CameraComponent,
  Color,
  ElementComponent,
  Entity,
  Layer,
} from 'playcanvas';

type Pair = [number, number];
type Quad = [number, number, number, number];
type Fitting = 'none' | 'stretch' | 'shrink' | 'both';

export interface UiSettings {
  screen: {
    enabled: boolean;
    /** In the scene, or over the whole window. */
    space: 'world' | 'overlay';
    /** Its size. An overlay has the size of the window, and this is the one that it is made for. */
    resolution: Pair;
    /** Whether an overlay grows with the width of the window (0), its height (1) or both. */
    scaleBlend: number;
    priority: number;
  };
  element: {
    enabled: boolean;
    kind: 'group' | 'image' | 'text';
    width: number;
    height: number;
    anchor: Quad;
    pivot: Pair;
    margin: Quad;
    color: Quad;
    image: string | null;
    /** The index of a frame of the sprite, or its name. */
    spriteFrame: number | string;
    mask: boolean;
    /** Top left, top right, bottom right and bottom left. */
    cornerRadius: Quad;
    /** It goes inward from the edge. 0 is none. */
    borderWidth: number;
    borderColor: Quad;
    /** From the Color at the top or the left to the `gradientColor`. */
    gradient: 'none' | 'vertical' | 'horizontal';
    gradientColor: Quad;
    text: string;
    key: string;
    font: string | null;
    fontSize: number;
    lineHeight: number;
    /** What is added between letters, as a part of the font size. */
    letterSpacing: number;
    alignment: Pair;
    wrapLines: boolean;
    /** Whether the text gets smaller until it fits, down to `minFontSize`. */
    autoSize: boolean;
    minFontSize: number;
    /** With `autoSize`: how many lines it can have, 0 for as many as fit. */
    maxLines: number;
    outlineColor: Quad;
    /** 1 is a tenth of the font size. */
    outlineThickness: number;
    shadowColor: Quad;
    /** To the right and up. 1 is 8% of the font size. */
    shadowOffset: Pair;
    /** Of a text, from 0 for a sharp edge to 1. Without an offset, it is a glow around the letters. */
    shadowSoftness: number;
    useInput: boolean;
  };
  button: {
    enabled: boolean;
    active: boolean;
    imageEntity: string | null;
    hitPadding: Quad;
    hoverTint: Quad;
    pressedTint: Quad;
    inactiveTint: Quad;
    fadeDuration: number;
  };
  'layout-group': {
    enabled: boolean;
    orientation: 'horizontal' | 'vertical';
    reverseX: boolean;
    reverseY: boolean;
    alignment: Pair;
    padding: Quad;
    spacing: Pair;
    widthFitting: Fitting;
    heightFitting: Fitting;
    wrap: boolean;
  };
  'scroll-view': {
    enabled: boolean;
    viewport: string | null;
    content: string | null;
    horizontal: boolean;
    vertical: boolean;
    scrollMode: 'clamp' | 'bounce' | 'infinite';
    bounceAmount: number;
    friction: number;
    dragThreshold: number;
    useMouseWheel: boolean;
    mouseWheelSensitivity: Pair;
  };
}

export const uiDefaults: UiSettings;
export function addLayoutGroup(entity: Entity, data: object): void;
export function addControls(
  entity: Entity,
  components: object[],
  entities: Map<string, Entity>,
): void;
export function addScreen(entity: Entity, data: object): void;
export function overlayUi(app: AppBase): { layer: Layer; camera: CameraComponent };
export function settleUi(app: AppBase): void;
export function isOverlayCamera(camera: CameraComponent): boolean;
export function addElement(entity: Entity, data: object): ElementComponent;
export function elementFile(data: object): string | null | undefined;
export function bindElementAsset(
  element: ElementComponent,
  data: object,
  asset: Asset | null,
): void;

type ColorValue = Color | [number, number, number, number];

declare module 'playcanvas' {
  /** What Easel adds to Elements. */
  interface ElementComponent {
    /** Of an image: top left, top right, bottom right and bottom left. One number sets all four. */
    get cornerRadius(): Quad;
    set cornerRadius(value: number | Quad);
    /** Of an image. It goes inward from the edge. 0 is none. */
    borderWidth: number;
    get borderColor(): Color;
    set borderColor(value: ColorValue);
    /** Of an image or a text: from its `color` at the top or the left to its `gradientColor`. */
    gradient: 'none' | 'vertical' | 'horizontal';
    get gradientColor(): Color;
    set gradientColor(value: ColorValue);
    /**
     * Of the shadow of a text, from 0 for a sharp edge to 1. Without a `shadowOffset`, it is a glow around
     * the letters.
     */
    shadowSoftness: number;
  }
}
