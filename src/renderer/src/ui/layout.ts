import { h } from './dom';

export interface LayoutPanels {
  toolbar: HTMLElement;
  hierarchy: HTMLElement;
  inspector: HTMLElement;
  project: HTMLElement;
}

export interface LayoutSlots {
  /** Element the scene view should render into. */
  sceneView: HTMLElement;
  /** Strip above the scene view, for its display options. Not shown while empty. */
  sceneToolbar: HTMLElement;
  /** Title of the Scene tab. */
  sceneTab: HTMLElement;
}

/**
 * Unity's default layout: Hierarchy left, Scene centre, Inspector right (full height),
 * Project along the bottom. Splitters resize the columns and the bottom row.
 */
export function createLayout(
  root: HTMLElement,
): LayoutSlots & { mount(panels: LayoutPanels): void } {
  const sceneView = h('div', { class: 'scene-view' });
  const sceneTab = h('span', { text: 'Scene' });
  const sceneToolbar = h('div', { class: 'panel-toolbar scene-toolbar' });

  const panel = (
    area: string,
    title: HTMLElement | string,
    ...content: HTMLElement[]
  ): HTMLElement =>
    h(
      'section',
      {
        class: `panel area-${area}`,
        attrs: { 'aria-label': typeof title === 'string' ? title : 'Scene' },
      },
      h('div', { class: 'panel-tabs' }, h('div', { class: 'panel-tab active' }, title)),
      ...content,
    );

  const toolbarSlot = h('div', { class: 'area-toolbar' });
  const hierarchyBody = h('div', { class: 'panel-body' });
  const inspectorBody = h('div', { class: 'panel-body' });
  const projectBody = h('div', { class: 'panel-body' });

  root.classList.add('editor-layout');
  root.replaceChildren(
    toolbarSlot,
    panel('hierarchy', 'Hierarchy', hierarchyBody),
    splitter('split-left', '--left-width', 'x', 1),
    panel('scene', sceneTab, sceneToolbar, h('div', { class: 'panel-body' }, sceneView)),
    splitter('split-right', '--right-width', 'x', -1),
    panel('inspector', 'Inspector', inspectorBody),
    splitter('split-bottom', '--bottom-height', 'y', -1),
    panel('project', 'Project', projectBody),
  );

  return {
    sceneView,
    sceneToolbar,
    sceneTab,
    mount(panels) {
      toolbarSlot.replaceChildren(panels.toolbar);
      hierarchyBody.replaceChildren(panels.hierarchy);
      inspectorBody.replaceChildren(panels.inspector);
      projectBody.replaceChildren(panels.project);
    },
  };
}

/**
 * A draggable divider that sets a CSS size variable on the layout.
 * @param direction 1 if dragging right/down grows the panel, -1 if it shrinks it.
 */
function splitter(area: string, cssVar: string, axis: 'x' | 'y', direction: 1 | -1): HTMLElement {
  const el = h('div', {
    class: `splitter splitter-${axis} area-${area}`,
    attrs: { role: 'separator', 'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal' },
  });
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const layout = el.parentElement;
    if (!layout) return;
    const start = axis === 'x' ? e.clientX : e.clientY;
    const initial = parseFloat(getComputedStyle(layout).getPropertyValue(cssVar)) || 250;
    el.classList.add('dragging');
    const move = (ev: PointerEvent): void => {
      const delta = ((axis === 'x' ? ev.clientX : ev.clientY) - start) * direction;
      const max = (axis === 'x' ? window.innerWidth : window.innerHeight) * 0.6;
      layout.style.setProperty(
        cssVar,
        `${Math.round(Math.max(120, Math.min(max, initial + delta)))}px`,
      );
    };
    const up = (): void => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
  return el;
}
