import type { Asset, ElementComponent, Entity } from 'playcanvas';

type Pair = [number, number];
type Quad = [number, number, number, number];

export interface UiSettings {
  screen: { enabled: boolean; resolution: Pair; priority: number };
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
    spriteFrame: number;
    mask: boolean;
    text: string;
    key: string;
    font: string | null;
    fontSize: number;
    lineHeight: number;
    alignment: Pair;
    wrapLines: boolean;
    useInput: boolean;
  };
}

export const uiDefaults: UiSettings;
export function addScreen(entity: Entity, data: object): void;
export function addElement(entity: Entity, data: object): ElementComponent;
export function elementFile(data: object): string | null | undefined;
export function bindElementAsset(
  element: ElementComponent,
  data: object,
  asset: Asset | null,
): void;
