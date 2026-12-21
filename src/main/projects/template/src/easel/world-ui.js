export const uiDefaults = {
  screen: { enabled: true, resolution: [320, 180], priority: 0 },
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
    text: 'Text',
    key: '',
    font: null,
    fontSize: 24,
    lineHeight: 28,
    alignment: [0.5, 0.5],
    wrapLines: true,
    useInput: false,
  },
};

export function addScreen(entity, data) {
  const { enabled, resolution, priority } = { ...uiDefaults.screen, ...data };
  entity.addComponent('screen', { enabled, resolution, priority, screenSpace: false });
}

/** A split anchor stretches just that axis. Preserve the Transform on the fixed axes. */
export function addElement(entity, data) {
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
  if (kind === 'image') options.mask = settings.mask;
  if (kind === 'text') {
    const { text, key, fontSize, lineHeight, alignment, wrapLines } = settings;
    Object.assign(options, {
      ...(key ? { key } : { text }),
      autoWidth: false,
      autoHeight: false,
      fontSize,
      lineHeight,
      alignment,
      wrapLines,
    });
  }
  entity.addComponent('element', options);
  return entity.element;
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
      element.spriteFrame = Math.min(data.spriteFrame ?? 0, asset.resource.frameKeys.length - 1);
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
