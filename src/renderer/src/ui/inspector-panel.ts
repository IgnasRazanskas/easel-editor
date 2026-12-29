import { LOOK_COLORS, sameSceneIcon, type SceneIcon } from '../../../shared/object-looks';
import { packageOfType } from '../../../shared/component-types';
import { packageTitle } from '../../../shared/packages';
import { commonTags } from '../../../shared/tags';
import type { Component } from '../core/component';
import { AnimComponent } from '../core/components/anim';
import { CameraComponent, type CameraProjection } from '../core/components/camera';
import { GSplatComponent } from '../core/components/gsplat';
import { SpriteComponent } from '../core/components/sprite';
import { spriteFields } from './sprite-fields';
import { WorldUiComponent } from '../core/components/world-ui';
import { worldUiFields } from './world-ui-fields';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { particleFields } from './particle-fields';
import {
  CharacterControllerComponent,
  ColliderComponent,
  JointComponent,
  RigidbodyComponent,
} from '../core/components/physics';
import { characterFields, colliderFields, jointFields, rigidbodyFields } from './physics-fields';
import { lightFields } from './light-fields';
import { LightComponent } from '../core/components/light';
import { findPackageType, listPackageTypes, PackageComponent } from '../core/components/package';
import { getComponentDefinition, listComponentDefinitions } from '../core/components/registry';
import { ScriptComponent, scriptType } from '../core/components/script';
import { SoundComponent } from '../core/components/sound';
import { TransformComponent } from '../core/components/transform';
import type { ComponentPlace, Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { labelFromName } from '../core/naming';
import { instanceRoot, overrideKey, propertyKey } from '../core/prefabs/overrides';
import type { Scene } from '../core/scene';
import { coversWindow } from '../core/ui-screens';
import type { InspectorSections } from '../extensions/inspector-sections';
import { scriptFolders, showAddComponentMenu, type AddItem } from './add-component-menu';
import { assetField } from './asset-field';
import { acceptComponentDrops, startComponentDrag, watchCopyKey } from './component-drag';
import { showContextMenu, type MenuEntry } from './context-menu';
import { h } from './dom';
import { droppedScripts, SCRIPT_DRAG_TYPE } from './drag-types';
import {
  checkbox,
  checkboxField,
  colorField,
  elementsOf,
  fieldRow,
  groupField,
  MIXED,
  numberField,
  selectField,
  vec3Field,
  vectorField,
  withProperties,
  type Field,
} from './fields';
import { icon, meshIcon, sceneIconName } from './icons';
import { animFields, meshRendererFields } from './model-fields';
import { showNotification } from './notifications';
import type { PackageManager } from './package-manager';
import { placeholderField } from './package-placeholder';
import { overrideEntries, overridesMenu } from './prefab-menus';
import type { ProjectController } from './project-controller';
import type { ProjectPanel } from './project-panel';
import { showSceneIconPicker } from './scene-icon-picker';
import { finishEditing, packageFields, scriptFields } from './script-fields';
import { soundFields } from './sound-fields';
import { tagEditor } from './tag-editor';

/** Why Z of UI that covers the window cannot be edited. */
const FLAT_UI =
  'UI that covers the window is flat, so Z does nothing. What is lower in the Hierarchy is drawn on top.';

/** An element that shows if the selected objects override something of their prefab. */
interface OverrideMark {
  element: HTMLElement;
  /** Gets the key of an override, see {@link overrideKey}. */
  matches: (key: string) => boolean;
}

/**
 * Shows and edits the selected GameObjects. With several selected, it shows the components they
 * all have; values that differ show "—", and edits apply to every selected object.
 *
 * Values that a prefab instance overrides are bold, as are the titles of components with overrides.
 * Right-clicking them can apply the overrides to the prefab or revert them.
 *
 * After selecting something in the Project panel, it describes that instead.
 */
export class InspectorPanel {
  readonly element: HTMLElement;
  private fields: Pick<Field, 'refresh'>[] = [];
  private marks: OverrideMark[] = [];
  /** The components shown, from top to bottom. */
  private sections: { type: string; element: HTMLElement }[] = [];
  /** Types of the components that are collapsed, whichever object shows them. */
  private readonly collapsed = new Set<string>();
  /** The section that shows where a dragged component or script would go. */
  private dropMark: HTMLElement | null = null;
  private nameInput: HTMLInputElement | null = null;
  private prefabOverrides: { button: HTMLButtonElement; root: GameObject } | null = null;
  private unsubscribeScene: () => void = () => undefined;
  /** What to do once the current changes are complete. */
  private queued: 'render' | 'refresh-prefab' | null = null;
  private isRefreshQueued = false;
  private _isShown = true;
  /** Something changed while the panel was not shown. */
  private isOutdated = false;

  constructor(
    private readonly editor: Editor,
    private readonly project?: Pick<ProjectPanel, 'events' | 'describeSelection'>,
    private readonly files?: Pick<ProjectController, 'openInCodeEditor'>,
    private readonly packageSections?: Pick<InspectorSections, 'events' | 'render'>,
    private readonly packageManager?: Pick<PackageManager, 'open'>,
  ) {
    this.element = h('div', { class: 'inspector' });
    packageSections?.events.on('changed', () => this.queue('render'));
    editor.events.on('selection-changed', () => this.render());
    editor.events.on('inspected-changed', () => this.render());
    project?.events.on('selection-changed', () => {
      if (editor.inspected !== 'project') return;
      finishEditing(this.element);
      this.render();
    });
    const refreshFiles = (): void => {
      if (editor.inspected === 'project') this.refreshFields();
    };
    editor.library.materials.events.on('changed', refreshFiles);
    editor.library.postProcessing.events.on('changed', refreshFiles);
    editor.library.sprites.events.on('changed', () => this.queue('render'));
    editor.library.events.on('texture-settings-changed', refreshFiles);
    editor.library.events.on('font-settings-changed', refreshFiles);
    editor.library.events.on('anim-events-changed', refreshFiles);
    editor.library.events.on('unsaved-changed', refreshFiles);
    editor.events.on('scene-replaced', (scene) => this.watch(scene));
    // In prefab mode, the objects are the prefab's.
    editor.events.on('prefab-mode-changed', () => this.watch(editor.scene));
    // Scripts may have gained or lost attributes.
    editor.library.events.on('changed', () => {
      finishEditing(this.element);
      this.render();
    });
    editor.library.prefabs.events.on('changed', () => this.queue('render'));
    this.attachDragEvents();
    this.watch(editor.scene);
  }

  get isShown(): boolean {
    return this._isShown;
  }

  /** Hides the panel, which then does not follow what changes until it is shown again. */
  set isShown(isShown: boolean) {
    if (isShown === this._isShown) return;
    if (!isShown) finishEditing(this.element);
    this._isShown = isShown;
    this.element.hidden = !isShown;
    if (isShown && this.isOutdated) this.render();
  }

  private get targets(): readonly GameObject[] {
    return this.editor.selection;
  }

  private watch(scene: Scene): void {
    this.unsubscribeScene();
    this.unsubscribeScene = scene.events.on('change', (change) => {
      if (change.kind === 'settings-changed' || change.kind === 'hierarchy-color-changed') return;
      if (!this._isShown) {
        this.isOutdated = true;
        return;
      }
      const selected = this.editor.isSelected(change.object);
      this.queue('refresh-prefab'); // the change can be anywhere in the instance
      switch (change.kind) {
        case 'component-changed':
          if (selected) this.refreshFields();
          return;
        case 'object-added':
        case 'object-removed':
          this.refreshSoon(); // script attributes may refer to it
          return;
        case 'object-static-changed':
          this.refreshFields(); // also those of objects in it
          return;
        case 'object-renamed':
          this.refreshFields();
          if (selected) this.refreshName();
          return;
        case 'object-moved':
          this.refreshSoon(); // objects are as static as what they are in
          return;
        case 'object-enabled-changed':
        case 'object-tags-changed':
        case 'scene-icon-changed':
          if (selected) this.refreshFields();
          return;
        case 'component-added':
        case 'component-removed':
        case 'component-moved':
          if (selected) this.render();
          return;
        case 'prefab-link-changed':
          if (selected) this.queue('render');
          return;
      }
    });
    this.render();
  }

  /**
   * Updates what is shown about prefabs after all changes of the current edit. Comparing an
   * instance with its prefab for each of them would be slow when many objects change at once.
   */
  private queue(update: 'render' | 'refresh-prefab'): void {
    const isFirst = this.queued === null;
    if (isFirst || update === 'render') this.queued = update;
    if (!isFirst) return;
    queueMicrotask(() => {
      const queued = this.queued;
      this.queued = null;
      if (queued === 'render') {
        finishEditing(this.element);
        this.render();
      } else {
        this.refreshPrefab();
      }
    });
  }

  /** What the menus of the shown components have, and what can be added, for each of them. */
  menuEntries(): MenuEntry[] {
    const { targets } = this;
    if (targets.length === 0 || (this.project && this.editor.inspected === 'project')) return [];
    const items = this.addComponentItems().map(({ label, action }) => ({ label, action }));
    const sections = this.sections.map(({ type }) => {
      const components = targets.flatMap((t) => t.getComponentByType(type) ?? []);
      const label = getComponentDefinition(type)?.displayName ?? type;
      return { label, submenu: this.componentMenu(type, components) };
    });
    return [{ label: 'Add Component', submenu: items }, ...sections];
  }

  private refreshFields(): void {
    if (!this._isShown) this.isOutdated = true;
    else for (const field of this.fields) field.refresh();
  }

  /** Refreshes the fields once for all objects that were added, removed or moved together. */
  private refreshSoon(): void {
    if (this.isRefreshQueued) return;
    this.isRefreshQueued = true;
    queueMicrotask(() => {
      this.isRefreshQueued = false;
      this.refreshFields();
    });
  }

  private render(): void {
    this.isOutdated = !this._isShown;
    if (this.isOutdated) return;
    this.fields = [];
    this.marks = [];
    this.sections = [];
    this.dropMark = null;
    this.nameInput = null;
    this.prefabOverrides = null;
    const isProject = this.project && this.editor.inspected === 'project';
    const packageSections = this.packageSections?.render(isProject ? [] : this.targets) ?? [];
    if (this.project && isProject) {
      const attrs = { role: 'group', 'aria-label': 'Details' };
      const { elements, fields } = this.project.describeSelection();
      this.fields = [...fields];
      this.element.replaceChildren(h('div', { class: 'project-details', attrs }, ...elements));
      return;
    }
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
    this.element.replaceChildren(
      this.header(targets),
      ...(targets.length === 1 ? this.prefabBar(active) : []),
      this.tagsRow(),
      ...sections,
      ...packageSections,
      this.addComponentButton(),
    );
    this.refreshPrefab();
  }

  // --- Prefabs ---------------------------------------------------------------------------

  /** Which prefab an object comes from, with a menu of everything its instance overrides. */
  private prefabBar(object: GameObject): HTMLElement[] {
    const root = instanceRoot(object);
    if (!root) return [];
    const { prefabs, library } = this.editor;
    const prefab = prefabs.prefabOf(root);
    if (!prefab) {
      const text = 'The prefab of this object is missing. Its values are kept.';
      return [h('div', { class: 'prefab-bar missing', text })];
    }

    const name = h(
      'button',
      {
        class: 'prefab-name',
        title: `Show ${prefab.path} in the Project panel`,
        attrs: { type: 'button' },
      },
      icon(prefab.base === null ? 'prefab' : 'prefabVariant'),
      h('span', { text: prefab.name }),
    );
    name.addEventListener('click', () => library.prefabs.events.emit('reveal-requested', prefab));

    const overrides = h('button', { class: 'prefab-overrides', attrs: { type: 'button' } });
    overrides.addEventListener('click', () => {
      const rect = overrides.getBoundingClientRect();
      showContextMenu(rect.left, rect.bottom + 2, overridesMenu(this.editor, root));
    });
    this.prefabOverrides = { button: overrides, root };
    return [h('div', { class: 'prefab-bar' }, name, overrides)];
  }

  /** Updates which values are marked as overridden, and how many the instance has. */
  private refreshPrefab(): void {
    if (!this._isShown) return;
    const { prefabs } = this.editor;
    const overridden = new Set(this.targets.flatMap((t) => [...prefabs.overriddenKeys(t)]));
    const keys = [...overridden];
    for (const { element, matches } of this.marks) {
      element.classList.toggle('overridden', keys.some(matches));
    }
    // Titles are only lighter in prefab instances, so that the bold ones stand out.
    this.element.classList.toggle(
      'shows-prefab',
      this.targets.some((t) => instanceRoot(t) !== null),
    );
    if (this.prefabOverrides) {
      const { button, root } = this.prefabOverrides;
      const count = prefabs.overridesOf(root).length;
      button.textContent = count === 0 ? 'No Overrides' : `Overrides (${count})`;
      button.disabled = count === 0;
    }
  }

  /** Marks an element if one of these is overridden; right-clicking it can apply or revert that. */
  private markOverrides(element: HTMLElement, ...keys: string[]): void {
    this.marks.push({ element, matches: (key) => keys.includes(key) });
    element.addEventListener('contextmenu', (e) => {
      const entries = this.overrideEntries((key) => keys.includes(key));
      if (entries.length === 0) return;
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, entries);
    });
  }

  /** @param matches Gets the key of an override, see {@link overrideKey}. */
  private overrideEntries(matches: (key: string) => boolean): MenuEntry[] {
    const all = this.targets.flatMap((t) => this.editor.prefabs.ownOverrides(t));
    const overrides = all.filter((o) => matches(overrideKey(o)));
    return overrideEntries(this.editor, overrides);
  }

  // --- Name and components ---------------------------------------------------------------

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
    this.markOverrides(input, 'name');

    const enabled = checkbox(
      'Enabled',
      targets,
      (t) => t.enabled,
      (t, value) => t.setEnabled(value),
      this.editor.history,
    );
    enabled.input.title = 'Enabled. A disabled object and its children are off in the game.';
    this.fields.push({ refresh: enabled.refresh });
    this.markOverrides(enabled.input, 'enabled');

    const count =
      targets.length > 1
        ? h('span', { class: 'selection-count', text: `${targets.length} objects` })
        : null;
    return h(
      'div',
      { class: 'inspector-header' },
      enabled.input,
      this.iconButton(),
      input,
      count,
      this.staticToggle(targets),
    );
  }

  /** The checkbox that says the objects never move. It shows if they do not because of a parent. */
  private staticToggle(targets: readonly GameObject[]): HTMLElement {
    // Parents first, so that objects in them that are selected too only follow them.
    const fromTheTop = [...targets].sort((a, b) => depthOf(a) - depthOf(b));
    const { input, refresh } = checkbox(
      'Static',
      fromTheTop,
      (t) => t.isStatic,
      (t, value) => t.makeStatic(value),
      this.editor.history,
    );
    const label = h('label', { class: 'static-toggle' }, input, 'Static');
    const refreshAll = (): void => {
      refresh();
      const parent =
        targets.length === 1 && targets[0]!.static === null ? targets[0]!.parent : null;
      label.title = parent?.isStatic
        ? `Static, because "${parent.name}" is. Untick it if this object moves.`
        : 'Static. This object and everything in it never moves, so the game can draw it faster.';
    };
    refreshAll();
    this.fields.push({ refresh: refreshAll });
    this.markOverrides(label, 'static');
    return label;
  }

  /** Shows what marks the selected objects in the scene view. Clicking it offers other icons. */
  private iconButton(): HTMLElement {
    const { editor } = this;
    const current = (): SceneIcon | null | undefined => {
      const [first = null, ...rest] = this.targets.map((t) => t.sceneIcon);
      return rest.every((other) => sameSceneIcon(first, other)) ? first : undefined;
    };
    const title = 'Icon in the Scene view';
    const button = h('button', {
      class: 'object-icon-button',
      title: `${title}. Click to choose an icon or a label with the name.`,
      attrs: { type: 'button', 'aria-label': title, 'aria-haspopup': 'dialog' },
    });
    const refresh = (): void => {
      const own = current();
      button.replaceChildren(icon(own ? sceneIconName(own.icon) : 'gameObject'));
      button.classList.toggle('colored', !!own);
      if (own) button.style.setProperty('--look', LOOK_COLORS[own.color]);
    };
    refresh();
    this.fields.push({ refresh });
    this.markOverrides(button, 'sceneIcon');
    button.addEventListener('click', () => {
      const rect = button.getBoundingClientRect();
      showSceneIconPicker(rect.left, rect.bottom + 2, {
        current,
        choose: (chosen) => editor.setSceneIcon(this.targets, chosen),
        recolor: (color) =>
          editor.history.transact('Scene Icon', () => {
            for (const target of this.targets) {
              if (target.sceneIcon) target.setSceneIcon({ ...target.sceneIcon, color });
            }
          }),
      });
    });
    return button;
  }

  /**
   * The tags of the selected objects. With several selected, it shows the tags they all have;
   * typing a tag gives it to all of them, and removing one takes it from all.
   */
  private tagsRow(): HTMLElement {
    const { editor } = this;
    const field = tagEditor({
      label: 'Tags',
      tags: () => commonTags(this.targets.map((t) => t.tags)),
      add: (tags) => editor.addTags(this.targets, tags),
      remove: (tag) => editor.removeTag(this.targets, tag),
    });
    this.fields.push({ refresh: field.refresh });
    const row = fieldRow('Tags', field.element);
    row.classList.add('tags-row');
    this.markOverrides(row, 'tags');
    return row;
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
      body.append(...elementsOf(field));
      const properties = [field.property ?? []].flat();
      if (properties.length > 0)
        this.markOverrides(field.element, ...properties.map((name) => propertyKey(type, name)));
    }

    this.watchPlaceholders(components);

    const scripts = components.filter((c) => c instanceof ScriptComponent);
    // Every component but the Transform can be switched off.
    const canDisable = components.every((c) => c.canBeDisabled);
    const header = h(
      'div',
      { class: 'component-header' },
      h('span', { class: 'foldout', text: '▾' }),
      componentIcon(type, scripts.length > 0),
      canDisable ? this.enabledCheckbox(title, components, type) : null,
      h('span', { class: 'component-title', text: title }),
    );
    const section = h(
      'section',
      { class: 'component', dataset: { type }, attrs: { 'aria-label': title } },
      header,
      body,
    );
    this.sections.push({ type, element: section });
    section.classList.toggle('collapsed', this.collapsed.has(type));
    header.addEventListener('click', (e) => {
      if ((e.target as Element).closest('.icon-button, .checkbox')) return;
      const isCollapsed = section.classList.toggle('collapsed');
      // Every object shows this component the same way, so does the next one that is selected.
      if (isCollapsed) this.collapsed.add(type);
      else this.collapsed.delete(type);
    });

    // The Transform and other mandatory components stay where they are.
    if (components.every((c) => c.gameObject?.canMove(c) ?? false)) {
      header.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || (e.target as Element).closest('.icon-button, .checkbox')) return;
        const dragged = { type, sources: [...this.targets] };
        startComponentDrag(e, { component: dragged, title, section });
      });
    }

    const [script] = scripts;
    if (script) {
      const source = this.editor.library.findScript(script.scriptName);
      if (source) header.title = source.path;
      else body.append(missingScriptNote(script.scriptName));
    }
    if (packageOfType(type) !== null) header.title = this.describePackageType(type);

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
    // The component has overrides, or was added to the instance. Its menu can apply and revert them.
    this.marks.push({ element: header, matches: isOfComponent(type) });
    header.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, this.componentMenu(type, components));
    });
    return section;
  }

  /** Shows a component of a package anew once it becomes a placeholder, or can be used again. */
  private watchPlaceholders(components: readonly Component[]): void {
    const areUsable = (): boolean =>
      components.every((c) => !(c instanceof PackageComponent) || c.problem === null);
    const wereUsable = areUsable();
    this.fields.push({
      refresh: () => {
        if (areUsable() !== wereUsable) this.queue('render');
      },
    });
  }

  /** What a component of a package is for, and which package it is from. */
  private describePackageType(type: string): string {
    const name = packageOfType(type);
    const item = this.editor.library.packages.find((other) => other.name === name);
    const from = `From the package ${item ? packageTitle(item) : name}`;
    const description = findPackageType(type)?.description;
    return description ? `${description}\n\n${from}` : from;
  }

  // --- Dragging --------------------------------------------------------------------------

  /**
   * Components are dragged by their headers, to put them in another order or onto another object.
   * Scripts are dragged in from the Project panel.
   */
  private attachDragEvents(): void {
    watchCopyKey();
    acceptComponentDrops(this.element, ({ type }, under, y) => {
      const drop = this.dropPlaceAt(under, y);
      if (!drop) return null;
      return {
        mark: drop.element,
        markClass: `drop-${drop.place.place}`,
        drop: () => this.editor.moveComponent(this.targets, type, drop.place),
      };
    });
    this.element.addEventListener('dragover', (e) => {
      const isScript = e.dataTransfer?.types.includes(SCRIPT_DRAG_TYPE);
      const drop = isScript ? this.dropPlaceAt(e.target as Element, e.clientY) : null;
      this.markDrop(drop?.element ?? null, drop?.place.place);
      if (!drop || !e.dataTransfer) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    this.element.addEventListener('dragleave', (e) => {
      if (!this.element.contains(e.relatedTarget as Node | null)) this.markDrop(null);
    });
    this.element.addEventListener('drop', (e) => {
      this.markDrop(null);
      const scripts = droppedScripts(e.dataTransfer);
      const drop = scripts.length > 0 ? this.dropPlaceAt(e.target as Element, e.clientY) : null;
      if (!drop) return;
      e.preventDefault();
      this.addScripts(scripts, drop.place);
    });
  }

  /** Adds scripts to the selected objects, one after the other from `place`. */
  private addScripts(names: readonly string[], place: ComponentPlace): void {
    const { editor, targets } = this;
    const known = names.filter((name) => editor.library.findScript(name));
    const missing = known.filter((name) => {
      const type = scriptType(name);
      return targets.some((t) => !t.hasComponent(type));
    });
    if (known.length > 0 && missing.length === 0) {
      showNotification('The selected objects have this script already.');
      return;
    }
    editor.history.transact('Add Component', () => {
      let at = place;
      for (const name of known) {
        editor.addScript(targets, name, at);
        at = { type: scriptType(name), place: 'after' };
      }
    });
  }

  /**
   * Where a dragged component or script would go: before or after the component the mouse is over,
   * depending on which half of it that is. Below the last one, it goes last.
   */
  private dropPlaceAt(
    under: Element,
    y: number,
  ): { place: ComponentPlace; element: HTMLElement } | null {
    const last = this.sections.at(-1);
    if (!last) return null;
    const over = under.closest('.component');
    const section = this.sections.find((s) => s.element === over) ?? last;
    const rect = section.element.getBoundingClientRect();
    const isBefore = over !== null && y < rect.top + rect.height / 2;
    // Nothing can go before the Transform, so that is the same as going after it.
    const place = isBefore && this.canPlace(section.type, 'before') ? 'before' : 'after';
    return { place: { type: section.type, place }, element: section.element };
  }

  /** False for going before a component that is mandatory, which has to stay first. */
  private canPlace(type: string, place: 'before' | 'after'): boolean {
    const object = this.editor.activeObject;
    const component = object?.getComponentByType(type);
    return place === 'after' || (component !== undefined && object?.canMove(component) === true);
  }

  /** Shows where something would go, with a line above or below a component. */
  private markDrop(section: HTMLElement | null, place: 'before' | 'after' = 'after'): void {
    this.dropMark?.classList.remove('drop-before', 'drop-after');
    this.dropMark = section;
    section?.classList.add(place === 'before' ? 'drop-before' : 'drop-after');
  }

  /**
   * Editing the script, copy and paste values, remove, and prefab overrides of a component of the
   * selected objects.
   */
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
    // Only scripts have source in the project, and a missing one has none.
    const script =
      source instanceof ScriptComponent ? editor.library.findScript(source.scriptName) : undefined;
    const { files } = this;
    if (script && files) {
      entries.unshift(
        { label: 'Edit Script', action: () => void files.openInCodeEditor(script.path) },
        { separator: true },
      );
    }
    const index = this.sections.findIndex((s) => s.type === type);
    const above = this.sections[index - 1];
    const below = this.sections[index + 1];
    if (components.every((c) => c.gameObject?.canMove(c) ?? false)) {
      const move = (to: ComponentPlace): void => editor.moveComponent(targets, type, to);
      entries.push(
        { separator: true },
        {
          label: 'Move Up',
          // Not above the Transform, or whatever else cannot be moved.
          disabled: !above || !this.canPlace(above.type, 'before'),
          action: () => {
            if (above) move({ type: above.type, place: 'before' });
          },
        },
        {
          label: 'Move Down',
          disabled: !below,
          action: () => {
            if (below) move({ type: below.type, place: 'after' });
          },
        },
      );
    }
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
    const overrides = this.overrideEntries(isOfComponent(type));
    if (overrides.length > 0) entries.push({ separator: true }, ...overrides);
    return entries;
  }

  /** Switches components on and off. Disabled ones stay in the scene but do nothing. */
  private enabledCheckbox(
    title: string,
    components: readonly Component[],
    type: string,
  ): HTMLElement {
    const { input, refresh } = checkbox(
      `${title} enabled`,
      components,
      (c) => c.enabled,
      (c, enabled) => c.setProperties({ enabled }),
      this.editor.history,
    );
    this.fields.push({ refresh });
    this.markOverrides(input, propertyKey(type, 'enabled'));
    return input;
  }

  private fieldsFor(components: Component[]): Field[] {
    const history = this.editor.history;
    if (components.length > 0 && components.every((c) => c instanceof PackageComponent)) {
      const type = findPackageType(components[0]!.type);
      if (type && components.every((c) => c.problem === null)) {
        return packageFields(this.editor, type, components);
      }
      const { packageManager } = this;
      const open = packageManager && ((name: string) => packageManager.open(name));
      return [placeholderField(this.editor.library.packages, components, open)];
    }
    const transforms = components.filter((c) => c instanceof TransformComponent);
    if (transforms.length === components.length && transforms.length > 0) {
      const isFlat = (): boolean =>
        transforms.every(({ gameObject }) => gameObject !== null && coversWindow(gameObject));
      const fields = [
        vec3Field(
          'Position',
          transforms,
          (t) => t.position,
          (t, v) => t.setPosition(v),
          history,
          (axis) => (axis === 2 && isFlat() ? FLAT_UI : null),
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
      return withProperties(fields, ['position', 'rotation', 'scale']);
    }
    const meshes = components.filter((c) => c instanceof MeshRendererComponent);
    if (meshes.length === components.length && meshes.length > 0) {
      return [...meshRendererFields(this.editor, meshes), layerField(this.editor, meshes)];
    }
    if (components.length && components.every((c) => c instanceof WorldUiComponent))
      return worldUiFields(this.editor, components);
    if (components.length && components.every((c) => c instanceof SpriteComponent))
      return [...spriteFields(this.editor, components), layerField(this.editor, components)];
    const splats = components.filter((c) => c instanceof GSplatComponent);
    if (splats.length && splats.length === components.length) {
      return [
        ...withProperties(
          [
            assetField(
              'Splat',
              { paths: this.editor.library.pathsOfType('gsplat'), canShow: true },
              this.editor,
              splats,
              (splat) => splat.asset,
              (splat, asset) => splat.setProperty('asset', asset),
            ),
            checkboxField(
              'Cast Shadows',
              splats,
              (splat) => splat.getProperty('castShadows'),
              (splat, castShadows) => splat.setProperty('castShadows', castShadows),
              history,
            ),
          ],
          ['asset', 'castShadows'],
        ),
        layerField(this.editor, splats),
      ];
    }
    if (components.every((c) => c instanceof ColliderComponent))
      return colliderFields(this.editor, components);
    if (components.every((c) => c instanceof RigidbodyComponent))
      return rigidbodyFields(this.editor, components);
    if (components.every((c) => c instanceof JointComponent))
      return jointFields(this.editor, components);
    if (components.every((c) => c instanceof CharacterControllerComponent))
      return characterFields(this.editor, components);
    const particles = components.filter((c) => c instanceof ParticleSystemComponent);
    if (particles.length && particles.length === components.length)
      return [...particleFields(this.editor, particles), layerField(this.editor, particles)];
    const lights = components.filter((c) => c instanceof LightComponent);
    if (lights.length && lights.length === components.length)
      return [...lightFields(this.editor, lights), layerField(this.editor, lights)];
    const anims = components.filter((c) => c instanceof AnimComponent);
    if (anims.length === components.length && anims.length > 0) {
      return animFields(this.editor, anims);
    }
    const sounds = components.filter((c) => c instanceof SoundComponent);
    if (sounds.length && sounds.length === components.length)
      return soundFields(this.editor, sounds);
    const cameras = components.filter((c) => c instanceof CameraComponent);
    if (cameras.length === components.length && cameras.length > 0) {
      const fields = [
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
        selectField(
          'Projection',
          [
            { value: 'perspective', label: 'Perspective' },
            { value: 'orthographic', label: 'Orthographic' },
          ],
          cameras,
          (c) => c.projection,
          (c, v) => c.setProperties({ projection: v as CameraProjection }),
          history,
        ),
        numberField(
          'Ortho Height',
          cameras,
          (c) => c.orthoHeight,
          (c, v) => c.setProperties({ orthoHeight: v }),
          history,
          { min: 0.001, max: 1e6 },
        ),
        colorField(
          'Background',
          cameras,
          (c) => c.clearColor,
          (c, v) => c.setProperties({ clearColor: v }),
          history,
        ),
        checkboxField(
          'Clear Color',
          cameras,
          (c) => c.getProperty('clearColorBuffer'),
          (c, v) => c.setProperties({ clearColorBuffer: v }),
          history,
        ),
        checkboxField(
          'Clear Depth',
          cameras,
          (c) => c.getProperty('clearDepthBuffer'),
          (c, v) => c.setProperties({ clearDepthBuffer: v }),
          history,
        ),
        checkboxField(
          'Clear Stencil',
          cameras,
          (c) => c.getProperty('clearStencilBuffer'),
          (c, v) => c.setProperties({ clearStencilBuffer: v }),
          history,
        ),
        vectorField(
          'Viewport Rect',
          4,
          cameras,
          (c) => c.rect,
          (c, v) => c.setProperties({ rect: clampRect(v) }),
          history,
        ),
        numberField(
          'Priority',
          cameras,
          (c) => c.priority,
          (c, v) => c.setProperties({ priority: Math.round(v) }),
          history,
          { min: -1000, max: 1000, step: 1 },
        ),
        checkboxField(
          'Frustum Culling',
          cameras,
          (c) => c.getProperty('frustumCulling'),
          (c, v) => c.setProperties({ frustumCulling: v }),
          history,
        ),
        assetField(
          'Post-Processing',
          { paths: this.editor.library.postProcessing.paths, canShow: true },
          this.editor,
          cameras,
          (c) => c.postProcessing,
          (c, postProcessing) => c.setProperties({ postProcessing }),
        ),
      ];
      fields.push(layerField(this.editor, cameras));
      return withProperties(fields, [
        'fov',
        'near',
        'far',
        'projection',
        'orthoHeight',
        'clearColor',
        'clearColorBuffer',
        'clearDepthBuffer',
        'clearStencilBuffer',
        'rect',
        'priority',
        'frustumCulling',
        'postProcessing',
        'layers',
      ]);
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
    const button = h('button', {
      class: 'add-component',
      text: 'Add Component',
      attrs: { type: 'button' },
    });
    button.disabled = this.addComponentItems().length === 0;
    button.addEventListener('click', () => {
      const rect = button.getBoundingClientRect();
      showAddComponentMenu(rect.left, rect.bottom + 2, this.addComponentItems());
    });
    return h('div', { class: 'add-component-row' }, button);
  }

  /**
   * Built-in components, those of packages and scripts that at least one selected object is
   * missing. The scripts are in folders like those of the project, so that the menu does not list
   * all of them at once.
   */
  private addComponentItems(): AddItem[] {
    const { editor, targets } = this;
    const isMissing = (type: string): boolean => targets.some((t) => !t.hasComponent(type));

    const add = (type: string): void =>
      editor.history.transact('Add Component', () => {
        for (const t of targets) {
          if (!t.hasComponent(type)) editor.addComponent(t, getComponentDefinition(type)!.create());
        }
      });

    const builtIn = listComponentDefinitions()
      .filter((d) => d.addable && isMissing(d.type))
      .map((d): AddItem => ({
        label: d.displayName,
        folders: [],
        kind: 'component',
        action: () => add(d.type),
      }));
    const packaged = listPackageTypes()
      .filter(({ type }) => isMissing(type))
      .map(({ type, title, menu }): AddItem => {
        const item = editor.library.packages.find((p) => p.name === packageOfType(type));
        const folder = menu ?? (item ? packageTitle(item) : type);
        return { label: title, folders: [folder], kind: 'package', action: () => add(type) };
      });
    const scripts = editor.library.scripts
      .filter((s) => isMissing(scriptType(s.name)))
      .map((s): AddItem => ({
        label: labelFromName(s.name),
        folders: scriptFolders(s.path),
        kind: 'script',
        action: () => editor.addScript(targets, s.name),
      }));
    return [...builtIn, ...packaged, ...scripts];
  }
}

/** Keeps a camera's viewport rectangle [x, y, width, height] inside the window. */
function clampRect([x = 0, y = 0, w = 1, h = 1]: readonly number[]): number[] {
  const left = Math.min(1 - 0.001, Math.max(0, x));
  const top = Math.min(1 - 0.001, Math.max(0, y));
  return [left, top, Math.min(1 - left, Math.max(0.001, w)), Math.min(1 - top, Math.max(0.001, h))];
}

/** Matches the keys of all overrides of a component, see {@link overrideKey}. */
function isOfComponent(type: string): (key: string) => boolean {
  return (key) => key === type || key.startsWith(propertyKey(type, ''));
}

function componentIcon(type: string, isScript: boolean): SVGSVGElement {
  if (type === MeshRendererComponent.type) return meshIcon('box');
  if (type === TransformComponent.type) return icon('move');
  if (type === AnimComponent.type) return icon('clip');
  if (type === ParticleSystemComponent.type) return icon('particles');
  if (type === SpriteComponent.type) return icon('image');
  return icon(isScript ? 'script' : 'gameObject');
}

function missingScriptNote(name: string): HTMLElement {
  const text = `The project has no script named "${name}". Its attribute values are kept.`;
  return h('div', { class: 'component-note', text });
}

function layerField(editor: Editor, targets: Component<{ layers: string[] }>[]): Field {
  const available = editor.library.game.layers.map((layer) => layer.name);
  const names = new Set([
    ...available,
    ...targets.flatMap((target) => target.getProperty('layers')),
  ]);
  const checks = [...names].map((name) =>
    checkboxField(
      available.includes(name) ? name : name + ' (missing)',
      targets,
      (target) => target.getProperty('layers').includes(name),
      (target, checked) => {
        const current = new Set(target.getProperty('layers'));
        if (checked) current.add(name);
        else current.delete(name);
        target.setProperties({ layers: [...current] });
      },
      editor.history,
    ),
  );
  return { ...groupField('Layers', checks), property: 'layers' };
}

/** How many objects an object is inside of. */
function depthOf(object: GameObject): number {
  return object.parent ? depthOf(object.parent) + 1 : 0;
}
