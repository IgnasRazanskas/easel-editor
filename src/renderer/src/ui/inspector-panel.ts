import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { Component } from '../core/component';
import { CameraComponent } from '../core/components/camera';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { getComponentDefinition, listComponentDefinitions } from '../core/components/registry';
import { ScriptComponent, scriptType } from '../core/components/script';
import { TransformComponent } from '../core/components/transform';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { labelFromName } from '../core/naming';
import type { Scene } from '../core/scene';
import { showContextMenu, type MenuEntry } from './context-menu';
import { h } from './dom';
import { checkbox, MIXED, numberField, selectField, vec3Field, type Field } from './fields';
import { icon, meshIcon } from './icons';
import { finishEditing, scriptFields } from './script-fields';

/**
 * Shows and edits the selected GameObjects. With several selected, it shows the components they
 * all have; values that differ show "—", and edits apply to every selected object.
 */
export class InspectorPanel {
  readonly element: HTMLElement;
  private fields: Pick<Field, 'refresh'>[] = [];
  private nameInput: HTMLInputElement | null = null;
  private unsubscribeScene: () => void = () => undefined;

  constructor(private readonly editor: Editor) {
    this.element = h('div', { class: 'inspector' });
    editor.events.on('selection-changed', () => this.render());
    editor.events.on('scene-replaced', (scene) => this.watch(scene));
    // Scripts may have gained or lost attributes.
    editor.library.events.on('changed', () => {
      finishEditing(this.element);
      this.render();
    });
    this.watch(editor.scene);
  }

  private get targets(): readonly GameObject[] {
    return this.editor.selection;
  }

  private watch(scene: Scene): void {
    this.unsubscribeScene();
    this.unsubscribeScene = scene.events.on('change', (change) => {
      const selected = this.editor.isSelected(change.object);
      switch (change.kind) {
        case 'component-changed':
          if (selected) this.refreshFields();
          return;
        case 'object-added':
        case 'object-removed':
          this.refreshFields(); // script attributes may refer to it
          return;
        case 'object-renamed':
          this.refreshFields();
          if (selected) this.refreshName();
          return;
        case 'component-added':
        case 'component-removed':
          if (selected) this.render();
          return;
      }
    });
    this.render();
  }

  private refreshFields(): void {
    for (const field of this.fields) field.refresh();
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

    const scripts = components.filter((c) => c instanceof ScriptComponent);
    const header = h(
      'div',
      { class: 'component-header' },
      h('span', { class: 'foldout', text: '▾' }),
      componentIcon(type, scripts.length > 0),
      scripts.length > 0 ? this.enabledCheckbox(title, scripts) : null,
      h('span', { class: 'component-title', text: title }),
    );
    const section = h('section', { class: 'component', dataset: { type } }, header, body);
    header.addEventListener('click', (e) => {
      if ((e.target as Element).closest('.icon-button, .checkbox')) return;
      section.classList.toggle('collapsed');
    });

    const [script] = scripts;
    if (script) {
      const source = this.editor.library.findScript(script.scriptName);
      if (source) header.title = source.path;
      else body.append(missingScriptNote(script.scriptName));
    }

    const more = h('button', {
      class: 'icon-button',
      title: 'Component options',
      attrs: { type: 'button', 'aria-label': `${title} options` },
    });
    more.appendChild(icon('more'));
    more.addEventListener('click', () => {
      const rect = more.getBoundingClientRect();
      showContextMenu(rect.left, rect.bottom + 2, this.componentMenu(type, components));
    });
    header.appendChild(more);
    header.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, this.componentMenu(type, components));
    });
    return section;
  }

  /** Copy and paste values, and remove, for one component of the selected objects. */
  private componentMenu(type: string, components: Component[]): MenuEntry[] {
    const { editor, targets } = this;
    const copied = editor.copiedComponentType;
    const source = components.at(-1); // the active object's component
    const entries: MenuEntry[] = [
      {
        label: 'Copy Component',
        action: () => {
          if (source) editor.copyComponent(source);
        },
      },
      {
        label: 'Paste Component Values',
        disabled: copied !== type,
        action: () => editor.pasteComponentValues(components),
      },
      {
        label: 'Paste Component As New',
        disabled: !targets.some((t) => editor.canPasteComponentAsNew(t)),
        action: () => editor.pasteComponentAsNew(targets),
      },
    ];
    if (components.every((c) => c.gameObject?.canRemove(c) ?? false)) {
      entries.push(
        { separator: true },
        {
          label: 'Remove Component',
          action: () =>
            editor.history.transact('Remove Component', () => {
              for (const c of components) {
                if (c.gameObject) editor.removeComponent(c.gameObject, c);
              }
            }),
        },
      );
    }
    return entries;
  }

  private enabledCheckbox(title: string, scripts: readonly ScriptComponent[]): HTMLElement {
    const { input, refresh } = checkbox(
      `${title} enabled`,
      scripts,
      (s) => s.enabled,
      (s, enabled) => s.setProperties({ enabled }),
      this.editor.history,
    );
    this.fields.push({ refresh });
    return input;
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
    const scripts = components.filter((c) => c instanceof ScriptComponent);
    const [script] = scripts;
    if (script && scripts.length === components.length) {
      const attributes = this.editor.library.findScript(script.scriptName)?.attributes ?? [];
      return scriptFields(this.editor, attributes, scripts);
    }
    return [];
  }

  private addComponentButton(): HTMLElement {
    const entries = this.addComponentEntries();
    const button = h('button', {
      class: 'add-component',
      text: 'Add Component',
      attrs: { type: 'button' },
    });
    button.disabled = entries.length === 0;
    button.addEventListener('click', () => {
      const rect = button.getBoundingClientRect();
      showContextMenu(rect.left, rect.bottom + 2, entries);
    });
    return h('div', { class: 'add-component-row' }, button);
  }

  /** Built-in components and scripts that at least one selected object is missing. */
  private addComponentEntries(): MenuEntry[] {
    const { editor, targets } = this;
    const isMissing = (type: string): boolean => targets.some((t) => !t.hasComponent(type));

    const builtIn: MenuEntry[] = listComponentDefinitions()
      .filter((d) => d.addable && isMissing(d.type))
      .map((d) => ({
        label: d.displayName,
        action: () =>
          editor.history.transact('Add Component', () => {
            for (const t of targets) {
              if (!t.hasComponent(d.type)) editor.addComponent(t, d.create());
            }
          }),
      }));
    const scripts: MenuEntry[] = editor.library.scripts
      .filter((s) => isMissing(scriptType(s.name)))
      .map((s) => ({
        label: labelFromName(s.name),
        action: () => editor.addScript(targets, s.name),
      }));
    const separator: MenuEntry[] = builtIn.length && scripts.length ? [{ separator: true }] : [];
    return [...builtIn, ...separator, ...scripts];
  }
}

function componentIcon(type: string, isScript: boolean): SVGSVGElement {
  if (type === MeshRendererComponent.type) return meshIcon('box');
  if (type === TransformComponent.type) return icon('move');
  return icon(isScript ? 'script' : 'gameObject');
}

function missingScriptNote(name: string): HTMLElement {
  const text = `The project has no script named "${name}". Its attribute values are kept.`;
  return h('div', { class: 'component-note', text });
}
