import {
  Color,
  ElementComponent,
  Entity,
  FITTING_BOTH,
  FITTING_NONE,
  FITTING_SHRINK,
  FITTING_STRETCH,
  Layer,
  LAYERID_UI,
  ORIENTATION_HORIZONTAL,
  ORIENTATION_VERTICAL,
  SCALEMODE_BLEND,
  SCALEMODE_NONE,
  SCROLL_MODE_BOUNCE,
  SCROLL_MODE_CLAMP,
  SCROLL_MODE_INFINITE,
  SORTMODE_MANUAL,
} from 'playcanvas';
import { finishFonts } from './fonts.js';
import { cameraSettings } from './lighting.js';
import { frameIndex } from './sprites.js';
import { batchUi } from './ui-batches.js';
import { extendElements, setShape, shapeDefaults } from './ui-shapes.js';

export const uiDefaults = {
  screen: {
    enabled: true,
    space: 'world',
    resolution: [320, 180],
    scaleBlend: 0.5,
    priority: 0,
  },
  element: {
    enabled: true,
    kind: 'image',
    width: 160,
    height: 48,
    anchor: [0.5, 0.5, 0.5, 0.5],
    pivot: [0.5, 0.5],
    margin: [0, 0, 0, 0],
    color: [1, 1, 1, 1],
    image: null,
    spriteFrame: 0,
    mask: false,
    ...shapeDefaults,
    text: 'Text',
    key: '',
    font: null,
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: 0,
    alignment: [0.5, 0.5],
    wrapLines: true,
    autoSize: false,
    minFontSize: 8,
    maxLines: 0,
    outlineColor: [0, 0, 0, 1],
    outlineThickness: 0,
    shadowColor: [0, 0, 0, 1],
    shadowOffset: [0, 0],
    shadowSoftness: 0,
    useInput: false,
  },
  button: {
    enabled: true,
    active: true,
    imageEntity: null,
    hitPadding: [0, 0, 0, 0],
    hoverTint: [0.75, 0.75, 0.75, 1],
    pressedTint: [0.5, 0.5, 0.5, 1],
    inactiveTint: [0.25, 0.25, 0.25, 1],
    fadeDuration: 0,
  },
  'layout-group': {
    enabled: true,
    orientation: 'horizontal',
    reverseX: false,
    reverseY: true,
    alignment: [0, 1],
    padding: [0, 0, 0, 0],
    spacing: [0, 0],
    widthFitting: 'none',
    heightFitting: 'none',
    wrap: false,
  },
  'scroll-view': {
    enabled: true,
    viewport: null,
    content: null,
    horizontal: false,
    vertical: true,
    scrollMode: 'clamp',
    bounceAmount: 0.1,
    friction: 0.05,
    dragThreshold: 10,
    useMouseWheel: true,
    mouseWheelSensitivity: [1, 1],
  },
};

const fitting = {
  none: FITTING_NONE,
  stretch: FITTING_STRETCH,
  shrink: FITTING_SHRINK,
  both: FITTING_BOTH,
};
const scrollModes = {
  clamp: SCROLL_MODE_CLAMP,
  bounce: SCROLL_MODE_BOUNCE,
  infinite: SCROLL_MODE_INFINITE,
};

export function layoutGroupOptions(data) {
  const { orientation, widthFitting, heightFitting, ...settings } = {
    ...uiDefaults['layout-group'],
    ...data,
  };
  return {
    ...settings,
    orientation: orientation === 'horizontal' ? ORIENTATION_HORIZONTAL : ORIENTATION_VERTICAL,
    widthFitting: fitting[widthFitting],
    heightFitting: fitting[heightFitting],
  };
}

export function addLayoutGroup(entity, data) {
  entity.addComponent('layoutgroup', layoutGroupOptions(data));
}

export function buttonOptions(entity, data, entities) {
  const { imageEntity, ...settings } = { ...uiDefaults.button, ...data };
  return { ...settings, imageEntity: imageEntity ? entities.get(imageEntity) : entity };
}

export function scrollViewOptions(entity, data, entities) {
  const { viewport, content, scrollMode, ...settings } = { ...uiDefaults['scroll-view'], ...data };
  return {
    ...settings,
    viewportEntity: viewport ? entities.get(viewport) : entity,
    contentEntity: entities.get(content),
    scrollMode: scrollModes[scrollMode],
  };
}

/** Resolve references only after all of the Elements exist, including in prefab copies. */
export function addControls(entity, components, entities) {
  for (const { type, ...data } of components) {
    if (type === 'layout-group') addLayoutGroup(entity, data);
    if (type === 'button') {
      const options = buttonOptions(entity, data, entities);
      if (options.enabled && entity.element) entity.element.useInput = true;
      entity.addComponent('button', options);
    }
    if (type === 'scroll-view') {
      const options = scrollViewOptions(entity, data, entities);
      if (options.enabled) {
        if (entity.element) entity.element.useInput = true;
        if (options.contentEntity?.element) options.contentEntity.element.useInput = true;
      }
      entity.addComponent('scrollview', options);
    }
  }
}

/**
 * What the engine calls the settings of a Screen, in the order in which one that is there already has to
 * get them. An overlay has the size of the window, and its `resolution` is the one that it is made for.
 */
export function screenOptions(data) {
  const { enabled, space, resolution, scaleBlend, priority } = { ...uiDefaults.screen, ...data };
  const isOverlay = space === 'overlay';
  return {
    enabled,
    priority,
    cull: isOverlay,
    screenSpace: isOverlay,
    scaleMode: isOverlay ? SCALEMODE_BLEND : SCALEMODE_NONE,
    ...(isOverlay ? { scaleBlend, referenceResolution: resolution } : { resolution }),
  };
}

export function addScreen(entity, data) {
  entity.addComponent('screen', screenOptions(data));
}

const overlays = new WeakMap();

/**
 * The layer of the UI that covers the window, and the camera that draws only that. It comes after all
 * others and fills the window, so the UI is there once with a split screen, and without the effects of
 * a camera. Nothing in the game finds it by looking through the entities.
 *
 * The Elements are in a layer that is off. The camera has it for the clicks on them, and draws them
 * together from another one. A camera with the same layers draws the same, for a picture of the UI.
 */
export function overlayUi(app) {
  const known = overlays.get(app);
  if (known) return known;
  const sorted = { transparentSortMode: SORTMODE_MANUAL };
  const layer = new Layer({ name: 'Overlay UI', enabled: false, ...sorted });
  const drawn = new Layer({ name: 'Overlay UI Batches', ...sorted });
  app.scene.layers.push(layer);
  app.scene.layers.push(drawn);
  // Like the root of an app, but apart from the one of the game.
  const root = new Entity('Overlay UI', app);
  root._enabledInHierarchy = true;
  const eye = new Entity('Overlay UI Camera', app);
  eye.addComponent('camera', {
    layers: [layer.id, drawn.id],
    priority: Number.MAX_SAFE_INTEGER,
    clearColor: Color.BLACK,
    clearColorBuffer: false,
    clearDepthBuffer: false,
  });
  root.addChild(eye);
  const { camera } = eye;
  batchUi(app, layer, drawn);
  app.on('prerender', () => {
    // A menu can be all that there is. Then nothing else removes the picture before.
    const isAlone = !app.systems.camera.cameras.some((c) => c !== camera && !c.renderTarget);
    if (camera.clearColorBuffer !== isAlone) camera.clearColorBuffer = isAlone;
    camera.gammaCorrection = cameraSettings(app).gammaCorrection;
  });
  const overlay = { layer, camera };
  overlays.set(app, overlay);
  return overlay;
}

/**
 * Finishes what Elements leave for right before the app draws its next frame: new letters, which of them is
 * above which, and which are in a mask. For a picture that is drawn apart from that.
 */
export function settleUi(app) {
  finishFonts();
  const { element, screen } = app.systems;
  const { processDrawOrderSyncQueue: syncDrawOrder } = screen;
  const { _onPrerender: syncMasks } = ElementComponent.prototype;
  app.off('prerender', syncDrawOrder);
  app.off('prerender', syncMasks);
  syncDrawOrder.call(screen);
  if (element._prerender) syncMasks.call({ system: element });
}

/** Whether a camera is the one of {@link overlayUi}. */
export function isOverlayCamera(camera) {
  return overlays.get(camera.system.app)?.camera === camera;
}

/** A split anchor stretches just that axis. Preserve the Transform on the fixed axes. */
export function elementOptions(data) {
  const settings = { ...uiDefaults.element, ...data };
  const { enabled, kind, anchor, pivot, width, height, color, useInput, margin } = settings;
  const [left, bottom, right, top] = margin;
  const options = {
    enabled,
    type: kind,
    anchor,
    pivot,
    width,
    height,
    useInput,
    color,
    opacity: color[3],
    ...(anchor[0] !== anchor[2] ? { left, right } : {}),
    ...(anchor[1] !== anchor[3] ? { bottom, top } : {}),
  };
  const { cornerRadius, borderWidth, borderColor, gradient, gradientColor } = settings;
  if (kind === 'image') {
    Object.assign(options, { mask: settings.mask, cornerRadius, borderWidth, borderColor });
  }
  if (kind !== 'group') Object.assign(options, { gradient, gradientColor });
  if (kind === 'text') {
    const { text, key, fontSize, lineHeight, alignment, wrapLines } = settings;
    const { letterSpacing, autoSize, minFontSize, maxLines } = settings;
    const { outlineColor, outlineThickness, shadowColor, shadowOffset, shadowSoftness } = settings;
    Object.assign(options, {
      ...(key ? { key } : { text }),
      autoWidth: false,
      autoHeight: false,
      fontSize,
      lineHeight,
      letterSpacing,
      alignment,
      wrapLines,
      // It is the size of the letters if they have room. The engine finds the one that fits.
      maxFontSize: fontSize,
      minFontSize: Math.min(minFontSize, fontSize),
      autoFitWidth: autoSize,
      autoFitHeight: autoSize,
      // Without room for more lines, the last one would go on beyond the Element.
      maxLines: autoSize && maxLines > 0 ? maxLines : -1,
      outlineColor,
      outlineThickness,
      shadowColor,
      shadowOffset,
      shadowSoftness,
    });
  }
  return options;
}

export function addElement(entity, data) {
  extendElements();
  const options = elementOptions(data);
  entity.addComponent('element', options);
  const { element } = entity;
  setShape(element, options);
  // It can get into another Screen later, as with a prefab that a script adds to one.
  element.on('set:screen', () => chooseLayer(element));
  element.on('screen:set:screenspace', () => chooseLayer(element));
  chooseLayer(element);
  if (element.system.app.elementInput) routeInput(element);
  return element;
}

function chooseLayer(element) {
  const isOverlay = element.screen?.screen.screenSpace === true;
  const id = isOverlay ? overlayUi(element.system.app).layer.id : LAYERID_UI;
  if (element.layers[0] !== id) element.layers = [id];
}

/** Keep native bubbling to Button and Scroll View, but skip the raw gameplay devices. */
function routeInput(element) {
  const mouse = element.system.app.mouse;
  const consume = (input) => {
    const event = input?.event;
    if (!event?.stopImmediatePropagation) return; // A script can fire an Element event too.
    // A button pressed outside the UI must still be released in the game.
    if (event.type === 'mouseup' && mouse?.isPressed(event.button)) return;
    event.stopImmediatePropagation();
  };
  for (const name of [
    'mousedown',
    'mouseup',
    'mousewheel',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
  ])
    element.on(name, consume);
}

export function elementFile(data) {
  if (data.kind === 'text') return data.font;
  if (data.kind !== 'group') return data.image;
}

/** Assets can arrive after the component in the Scene view. */
export function bindElementAsset(element, data, asset) {
  if (!asset?.resource) return;
  if (element.type === 'image') {
    if (asset.type === 'texture') element.textureAsset = asset.id;
    if (asset.type === 'sprite') {
      element.spriteAsset = asset.id;
      element.spriteFrame = frameIndex(data.spriteFrame ?? 0, asset.resource.frameKeys);
    }
  }
  if (element.type === 'text' && asset.type === 'font') {
    const i18n = element.system.app.i18n;
    const glyphs = () => {
      const text = element.key ? i18n.getText(element.key) : element.text;
      asset.resource?.updateTextures(text.replace(/[\r\n\t]/g, ''));
    };
    glyphs();
    element.fontAsset = asset.id;
    if (element.key) {
      i18n.on('change', glyphs);
      i18n.on('data:add', glyphs);
      element.once('beforeremove', () => {
        i18n.off('change', glyphs);
        i18n.off('data:add', glyphs);
      });
    }
  }
}
