import type { Component } from './component';
import { WorldUiComponent } from './components/world-ui';
import { createId, GameObject } from './game-object';
import type { Vec3 } from './math';

/** The ready-made UI objects that the Hierarchy can create. */
export type UiTemplate =
  | 'screen'
  | 'overlay-screen'
  | 'panel'
  | 'image'
  | 'text'
  | 'button'
  | 'group'
  | 'layout-group'
  | 'scroll-view';

export const UI_TEMPLATES: readonly { template: UiTemplate; label: string }[] = [
  { template: 'screen', label: 'Screen' },
  { template: 'overlay-screen', label: 'Overlay Screen' },
  { template: 'panel', label: 'Panel' },
  { template: 'image', label: 'Image' },
  { template: 'text', label: 'Text' },
  { template: 'button', label: 'Button' },
  { template: 'group', label: 'Group' },
  { template: 'layout-group', label: 'Layout Group' },
  { template: 'scroll-view', label: 'Scroll View' },
];

/** An object that is not in a scene yet, with the objects that go below it. */
export interface UiNode {
  object: GameObject;
  children: UiNode[];
}

/** A Screen is 320 by 180 local units: at this scale it covers 3.2 by 1.8 world units. */
const SCREEN_SCALE: Vec3 = [0.01, 0.01, 0.01];

/** What an overlay is made for. At this size a button is as large as it is in most games. */
const OVERLAY_RESOLUTION = [1280, 720];

/** Fills the parent, whatever its size. */
const STRETCH = { anchor: [0, 0, 1, 1], margin: [0, 0, 0, 0] };

function ui(
  type: ConstructorParameters<typeof WorldUiComponent>[0],
  data: Record<string, unknown> = {},
): WorldUiComponent {
  return new WorldUiComponent(type, { type, ...data });
}

function element(data: Record<string, unknown>): WorldUiComponent {
  return ui('element', data);
}

function make(
  name: string,
  components: Component[],
  children: UiNode[] = [],
  id = createId(),
): UiNode {
  const object = new GameObject(name, { id });
  for (const component of components) object.addComponent(component);
  return { object, children };
}

/**
 * Builds the objects of a template. Only a Screen can be at the top of the UI: the others are made to
 * go inside of one.
 * @param font Path of the font that text uses. Null leaves it empty, so the text is not drawn.
 */
export function buildUiTemplate(template: UiTemplate, font: string | null): UiNode {
  switch (template) {
    case 'screen': {
      const screen = make('Screen', [ui('screen')]);
      screen.object.transform.setScale(SCREEN_SCALE);
      return screen;
    }
    case 'overlay-screen': {
      const settings = { space: 'overlay', resolution: OVERLAY_RESOLUTION };
      const screen = make('Overlay Screen', [ui('screen', settings)]);
      // Only for the Scene view, where it stands in the world to be edited.
      screen.object.transform.setScale(SCREEN_SCALE);
      return screen;
    }
    case 'panel':
      return make('Panel', [element({ width: 200, height: 120, color: [0.12, 0.15, 0.2, 1] })]);
    case 'image':
      return make('Image', [element({ width: 100, height: 100 })]);
    case 'text':
      return make('Text', [element({ kind: 'text', width: 160, height: 32, font })]);
    case 'group':
      return make('Group', [element({ kind: 'group', width: 200, height: 200 })]);
    case 'layout-group':
      return make('Layout Group', [
        element({ kind: 'group', width: 200, height: 200 }),
        ui('layout-group', { spacing: [8, 8] }),
      ]);
    case 'button':
      return make(
        'Button',
        [element({ width: 160, height: 48, color: [0.25, 0.45, 0.85, 1] }), ui('button')],
        [make('Label', [element({ kind: 'text', ...STRETCH, text: 'Button', font })])],
      );
    case 'scroll-view': {
      const content = make('Content', [
        element({
          kind: 'group',
          width: 200,
          height: 300,
          anchor: [0, 1, 0, 1],
          pivot: [0, 1],
        }),
        ui('layout-group', { orientation: 'vertical', spacing: [0, 8] }),
      ]);
      return make(
        'Scroll View',
        [
          element({ width: 200, height: 150, mask: true, color: [0.12, 0.15, 0.2, 1] }),
          ui('scroll-view', { content: content.object.id }),
        ],
        [content],
      );
    }
  }
}
