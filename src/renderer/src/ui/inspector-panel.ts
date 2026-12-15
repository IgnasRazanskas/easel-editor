import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { Component } from '../core/component';
import { CameraComponent } from '../core/components/camera';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { getComponentDefinition, listComponentDefinitions } from '../core/components/registry';
import { TransformComponent } from '../core/components/transform';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Scene } from '../core/scene';
import { showContextMenu } from './context-menu';
import { h } from './dom';
import { MIXED, numberField, selectField, vec3Field, type Field } from './fields';
import { icon, meshIcon } from './icons';

/**
 * Shows and edits the selected GameObjects. With several selected, it shows the components they
 * all have; values that differ show "—", and edits apply to every selected object.
 */
export class InspectorPanel {
  readonly element: HTMLElement;
  private fields: Field[] = [];
  private nameInput: HTMLInputElement | null = null;
  private unsubscribeScene: () => void = () => undefined;

  constructor(private readonly editor: Editor) {
    this.element = h('div', { class: 'inspector' });
    editor.events.on('selection-changed', () => this.render());
    editor.events.on('scene-replaced', (scene) => this.watch(scene));
    this.watch(editor.scene);
  }

  private get targets(): readonly GameObject[] {
    return this.editor.selection;
  }

  private watch(scene: Scene): void {
    this.unsubscribeScene();
    this.unsubscribeScene = scene.events.on('change', (change) => {
      if (!('object' in change) || !this.editor.isSelected(change.object)) return;
      switch (change.kind) {
        case 'component-changed':
          for (const field of this.fields) field.refresh();
          break;
        case 'object-renamed':
          this.refreshName();
          break;
        case 'component-added':
        case 'component-removed':
          this.render();
          break;
      }
    });
    this.render();
  }

  private render(): void {
    this.fields = [];
    this.nameInput = null;
    const targets = this.targets;
    const active = this.editor.activeObject;
    if (!active) {
      this.element.replaceChildren(h('div', { class: 'empty-state', text: 'Nothing selected' }));
      return;
    }

    // Components every selected object has, in the active object's order.
    const sections = active.components
      .filter((c) => targets.every((t) => t.hasComponent(c.type)))
      .map((c) =>
        this.componentSection(
          c.type,
          targets.map((t) => t.getComponentByType(c.type)!),
        ),
      );
    this.element.replaceChildren(this.header(targets), ...sections, this.addComponentButton());
  }

  private header(targets: readonly GameObject[]): HTMLElement {
    const input = h('input', {
      class: 'name-input',
      attrs: { type: 'text', spellcheck: 'false', 'aria-label': 'Name' },
    });
    input.addEventListener('change', () => {
      this.editor.history.transact('Rename', () => {
        for (const target of this.targets) this.editor.rename(target, input.value);
      });
      this.refreshName();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
    this.nameInput = input;
    this.refreshName();

    const count =
      targets.length > 1
        ? h('span', { class: 'selection-count', text: `${targets.length} objects` })
        : null;
    return h('div', { class: 'inspector-header' }, icon('gameObject'), input, count);
  }

  private refreshName(): void {
    const input = this.nameInput;
    if (!input || document.activeElement === input) return;
    const names = new Set(this.targets.map((t) => t.name));
    const [only] = names;
    input.value = names.size === 1 && only !== undefined ? only : '';
    input.placeholder = names.size === 1 ? '' : MIXED;
  }

  private componentSection(type: string, components: Component[]): HTMLElement {
    const definition = getComponentDefinition(type);
    const title = definition?.displayName ?? type;
    const body = h('div', { class: 'component-body' });
    for (const field of this.fieldsFor(components)) {
      this.fields.push(field);
      body.appendChild(field.element);
    }

    const header = h(
      'div',
      { class: 'component-header' },
      h('span', { class: 'foldout', text: '▾' }),
      type === MeshRendererComponent.type
        ? meshIcon('box')
        : icon(type === TransformComponent.type ? 'move' : 'gameObject'),
      h('span', { class: 'component-title', text: title }),
    );
    const section = h('section', { class: 'component', dataset: { type } }, header, body);
    header.addEventListener('click', (e) => {
      if ((e.target as Element).closest('.icon-button')) return;
      section.classList.toggle('collapsed');
    });

    const removable = components.every((c) => c.gameObject?.canRemove(c) ?? false);
    if (removable) {
      const more = h('button', {
        class: 'icon-button',
        title: 'Component options',
        attrs: { type: 'button', 'aria-label': `${title} options` },
      });
      more.appendChild(icon('more'));
      more.addEventListener('click', () => {
        const rect = more.getBoundingClientRect();
        showContextMenu(rect.left, rect.bottom + 2, [
          {
            label: 'Remove Component',
            action: () =>
              this.editor.history.transact('Remove Component', () => {
                for (const c of components) {
                  if (c.gameObject) this.editor.removeComponent(c.gameObject, c);
                }
              }),
          },
        ]);
      });
      header.appendChild(more);
    }
    return section;
  }

  private fieldsFor(components: Component[]): Field[] {
    const history = this.editor.history;
    const transforms = components.filter((c) => c instanceof TransformComponent);
    if (transforms.length === components.length && transforms.length > 0) {
      return [
        vec3Field(
          'Position',
          transforms,
          (t) => t.position,
          (t, v) => t.setPosition(v),
          history,
        ),
        vec3Field(
          'Rotation',
          transforms,
          (t) => t.rotation,
          (t, v) => t.setRotation(v),
          history,
        ),
        vec3Field(
          'Scale',
          transforms,
          (t) => t.scale,
          (t, v) => t.setScale(v),
          history,
        ),
      ];
    }
    const meshes = components.filter((c) => c instanceof MeshRendererComponent);
    if (meshes.length === components.length && meshes.length > 0) {
      return [
        selectField(
          'Mesh',
          BUILTIN_MESHES.map((m) => ({ value: m.ref, label: m.name })),
          meshes,
          (m) => m.mesh,
          (m, ref) => m.setMesh(ref),
          history,
        ),
      ];
    }
    const cameras = components.filter((c) => c instanceof CameraComponent);
    if (cameras.length === components.length && cameras.length > 0) {
      return [
        numberField(
          'Field of View',
          cameras,
          (c) => c.fov,
          (c, v) => c.setProperties({ fov: v }),
          history,
          { min: 1, max: 179 },
        ),
        numberField(
          'Near',
          cameras,
          (c) => c.near,
          (c, v) => c.setProperties({ near: v }),
          history,
          { min: 0.001, max: 1e6 },
        ),
        numberField(
          'Far',
          cameras,
          (c) => c.far,
          (c, v) => c.setProperties({ far: v }),
          history,
          { min: 0.01, max: 1e7 },
        ),
      ];
    }
    return [];
  }

  private addComponentButton(): HTMLElement {
    const targets = this.targets;
    // Components that at least one selected object is missing.
    const available = listComponentDefinitions().filter(
      (d) => d.addable && targets.some((t) => !t.hasComponent(d.type)),
    );
    const button = h('button', {
      class: 'add-component',
      text: 'Add Component',
      attrs: { type: 'button' },
    });
    button.disabled = available.length === 0;
    button.addEventListener('click', () => {
      const rect = button.getBoundingClientRect();
      showContextMenu(
        rect.left,
        rect.bottom + 2,
        available.map((d) => ({
          label: d.displayName,
          action: () =>
            this.editor.history.transact('Add Component', () => {
              for (const t of this.targets) {
                if (!t.hasComponent(d.type)) this.editor.addComponent(t, d.create());
              }
            }),
        })),
      );
    });
    return h('div', { class: 'add-component-row' }, button);
  }
}
