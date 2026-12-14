import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { Component } from '../core/component';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { getComponentDefinition, listComponentDefinitions } from '../core/components/registry';
import { TransformComponent } from '../core/components/transform';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Scene } from '../core/scene';
import { showContextMenu } from './context-menu';
import { h } from './dom';
import { selectField, vec3Field, type Field } from './fields';
import { icon, meshIcon } from './icons';

/** Shows and edits the selected GameObject's name and components. */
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

  private watch(scene: Scene): void {
    this.unsubscribeScene();
    this.unsubscribeScene = scene.events.on('change', (change) => {
      if (!('object' in change) || change.object !== this.editor.selection) return;
      switch (change.kind) {
        case 'component-changed':
          for (const field of this.fields) field.refresh();
          break;
        case 'object-renamed':
          if (this.nameInput && document.activeElement !== this.nameInput) {
            this.nameInput.value = change.object.name;
          }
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
    const object = this.editor.selection;
    if (!object) {
      this.element.replaceChildren(h('div', { class: 'empty-state', text: 'Nothing selected' }));
      return;
    }

    const sections = object.components.map((c) => this.componentSection(object, c));
    this.element.replaceChildren(this.header(object), ...sections, this.addComponentButton(object));
  }

  private header(object: GameObject): HTMLElement {
    const input = h('input', {
      class: 'name-input',
      attrs: { type: 'text', spellcheck: 'false', 'aria-label': 'Name' },
    });
    input.value = object.name;
    input.addEventListener('change', () => {
      this.editor.rename(object, input.value);
      input.value = object.name;
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
    this.nameInput = input;
    return h('div', { class: 'inspector-header' }, icon('gameObject'), input);
  }

  private componentSection(object: GameObject, component: Component): HTMLElement {
    const definition = getComponentDefinition(component.type);
    const title = definition?.displayName ?? component.type;
    const body = h('div', { class: 'component-body' });

    for (const field of this.fieldsFor(component)) {
      this.fields.push(field);
      body.appendChild(field.element);
    }

    const header = h(
      'div',
      { class: 'component-header' },
      h('span', { class: 'foldout', text: '▾' }),
      component instanceof MeshRendererComponent
        ? meshIcon('box')
        : icon(component instanceof TransformComponent ? 'move' : 'gameObject'),
      h('span', { class: 'component-title', text: title }),
    );
    const section = h(
      'section',
      { class: 'component', dataset: { type: component.type } },
      header,
      body,
    );

    header.addEventListener('click', (e) => {
      if ((e.target as Element).closest('.icon-button')) return;
      section.classList.toggle('collapsed');
    });

    if (definition?.removable ?? true) {
      const more = h('button', {
        class: 'icon-button',
        title: 'Component options',
        attrs: { type: 'button', 'aria-label': `${title} options` },
      });
      more.appendChild(icon('more'));
      more.addEventListener('click', () => {
        const rect = more.getBoundingClientRect();
        showContextMenu(rect.left, rect.bottom + 2, [
          { label: 'Remove Component', action: () => object.removeComponent(component) },
        ]);
      });
      header.appendChild(more);
    }
    return section;
  }

  private fieldsFor(component: Component): Field[] {
    if (component instanceof TransformComponent) {
      return [
        vec3Field(
          'Position',
          () => component.position,
          (v) => component.setPosition(v),
        ),
        vec3Field(
          'Rotation',
          () => component.rotation,
          (v) => component.setRotation(v),
        ),
        vec3Field(
          'Scale',
          () => component.scale,
          (v) => component.setScale(v),
        ),
      ];
    }
    if (component instanceof MeshRendererComponent) {
      return [
        selectField(
          'Mesh',
          BUILTIN_MESHES.map((m) => ({ value: m.ref, label: m.name })),
          () => component.mesh,
          (ref) => component.setMesh(ref),
        ),
      ];
    }
    return [];
  }

  private addComponentButton(object: GameObject): HTMLElement {
    const available = listComponentDefinitions().filter(
      (d) => d.addable && !object.hasComponent(d.type),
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
          action: () => object.addComponent(d.create()),
        })),
      );
    });
    return h('div', { class: 'add-component-row' }, button);
  }
}
