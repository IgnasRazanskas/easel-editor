import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { Editor } from '../core/editor';
import { h } from './dom';
import { ASSET_DRAG_TYPE } from './drag-types';
import { icon, meshIcon } from './icons';

/**
 * Assets you can place in a scene. For now this lists the built-in meshes, which every project
 * can use. Drag one into the Scene view or the Hierarchy, or double-click to add it.
 */
export class ProjectPanel {
  readonly element: HTMLElement;

  constructor(editor: Editor) {
    const folders = h(
      'div',
      { class: 'project-folders', attrs: { role: 'tree', 'aria-label': 'Folders' } },
      h(
        'div',
        { class: 'tree-row selected', attrs: { role: 'treeitem', 'aria-selected': 'true' } },
        icon('folder'),
        h('span', { class: 'tree-label', text: 'Built-in' }),
      ),
    );

    const grid = h('div', { class: 'asset-grid', attrs: { role: 'list', 'aria-label': 'Assets' } });
    for (const mesh of BUILTIN_MESHES) {
      const tile = h(
        'div',
        {
          class: 'asset-tile',
          title: `${mesh.name} — drag into the scene, or double-click to add`,
          dataset: { ref: mesh.ref },
          attrs: { role: 'listitem', draggable: 'true', tabindex: '0' },
        },
        h('div', { class: 'asset-thumb' }, meshIcon(mesh.primitive)),
        h('div', { class: 'asset-name', text: mesh.name }),
      );
      tile.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData(ASSET_DRAG_TYPE, mesh.ref);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
      });
      tile.addEventListener('dblclick', () => editor.createMesh(mesh.ref));
      tile.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') editor.createMesh(mesh.ref);
      });
      grid.appendChild(tile);
    }

    this.element = h(
      'div',
      { class: 'project' },
      folders,
      h(
        'div',
        { class: 'project-content' },
        h('div', { class: 'breadcrumb', text: 'Built-in' }),
        grid,
      ),
    );
  }
}
