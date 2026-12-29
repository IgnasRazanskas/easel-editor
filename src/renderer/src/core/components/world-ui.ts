import {
  uiDefaults,
  type UiSettings,
} from '../../../../main/projects/template/src/easel/world-ui.js';
import { isFrameRef } from '../../../../shared/sprites';
import { Component, omitDefaults, type ComponentData } from '../component';

type UiType = keyof UiSettings;
export const uiTypes = Object.keys(uiDefaults) as UiType[];
export const uiReferences = new Set(['imageEntity', 'viewport', 'content']);
const fitting = ['none', 'stretch', 'shrink', 'both'];

export const uiChoices: Record<string, string[]> = {
  space: ['world', 'overlay'],
  kind: ['image', 'text', 'group'],
  orientation: ['horizontal', 'vertical'],
  widthFitting: fitting,
  heightFitting: fitting,
  scrollMode: ['clamp', 'bounce', 'infinite'],
  gradient: ['none', 'vertical', 'horizontal'],
};

interface Range {
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  slider?: boolean;
  /** What the left and the right end of the slider mean. */
  ends?: readonly [string, string];
}

export const uiRanges: Record<string, Range> = {
  priority: { min: 0, max: 127, integer: true },
  resolution: { min: 1, integer: true },
  scaleBlend: { min: 0, max: 1, step: 0.01, slider: true, ends: ['Width', 'Height'] },
  anchor: { min: 0, max: 1 },
  pivot: { min: 0, max: 1 },
  alignment: { min: 0, max: 1 },
  color: { min: 0, max: 1 },
  width: { min: 0 },
  height: { min: 0 },
  cornerRadius: { min: 0 },
  borderWidth: { min: 0 },
  borderColor: { min: 0, max: 1 },
  gradientColor: { min: 0, max: 1 },
  fontSize: { min: 1 },
  lineHeight: { min: 1 },
  letterSpacing: { min: -0.5, max: 2, step: 0.01 },
  minFontSize: { min: 1 },
  maxLines: { min: 0, integer: true },
  outlineColor: { min: 0, max: 1 },
  outlineThickness: { min: 0, max: 1 },
  shadowColor: { min: 0, max: 1 },
  shadowOffset: { min: -1, max: 1 },
  shadowSoftness: { min: 0, max: 1 },
  hoverTint: { min: 0, max: 1 },
  pressedTint: { min: 0, max: 1 },
  inactiveTint: { min: 0, max: 1 },
  hitPadding: { min: 0 },
  fadeDuration: { min: 0 },
  friction: { min: 0, max: 1 },
  bounceAmount: { min: 0 },
  dragThreshold: { min: 0 },
};

const assets: Record<string, RegExp> = {
  font: /\.ttf$/i,
  image: /\.(sprite\.json|avif|basis|dds|hdr|jpe?g|ktx2?|png|webp)$/i,
};

function valid(key: string, value: unknown, initial: unknown): boolean {
  if (uiReferences.has(key)) return value === null || (typeof value === 'string' && !!value.trim());
  const pattern = assets[key];
  if (pattern) {
    return (
      value === null ||
      (typeof value === 'string' &&
        pattern.test(value) &&
        !/[\\:]/.test(value) &&
        value.split('/').every((part) => part && part !== '.' && part !== '..'))
    );
  }
  if (key === 'spriteFrame') return isFrameRef(value);
  if (uiChoices[key]) return typeof value === 'string' && uiChoices[key].includes(value);
  const { min = -Infinity, max = Infinity, integer } = uiRanges[key] ?? {};
  const numeric = (v: unknown) =>
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= min &&
    v <= max &&
    (!integer || Number.isSafeInteger(v));
  if (Array.isArray(initial))
    return Array.isArray(value) && value.length === initial.length && value.every(numeric);
  return typeof initial === 'number' ? numeric(value) : typeof value === typeof initial;
}

/** All properties are flat. The same defaults drive the Inspector, scene files and engine. */
export class WorldUiComponent extends Component {
  constructor(
    readonly type: UiType,
    data?: ComponentData,
  ) {
    const props: Record<string, unknown> = { ...uiDefaults[type] };
    if (data) {
      for (const [key, initial] of Object.entries(props)) {
        const value = data[key];
        if (value === undefined) continue;
        if (!valid(key, value, initial)) throw new TypeError('Invalid ' + type + '.' + key);
        props[key] = value;
      }
    }
    super(props);
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), uiDefaults[this.type]);
  }
}
