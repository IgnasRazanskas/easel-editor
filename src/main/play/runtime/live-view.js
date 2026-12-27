import { projectAssets } from '../../projects/template/src/easel/load-assets.js';
import { updateAsset } from './editor-link.js';
import { componentOf } from './live-components.js';
import { LiveScene } from './live.js';
import { readObject, readTransform } from './read-objects.js';

/**
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {import('playcanvas').Entity} Entity
 * @typedef {import('../../../shared/live-game').LiveRequest} LiveRequest
 * @typedef {import('../../../shared/live-game').LiveEdits} LiveEdits
 * @typedef {import('../../../shared/live-game').ObjectEdit} ObjectEdit
 *
 * @typedef {object} Known - What the editor knows of an entity.
 * @property {Entity} entity
 * @property {string | null} parent
 * @property {string} name
 * @property {boolean} enabled
 * @property {string[]} tags
 * @property {string[]} components - What the engine calls them.
 * @property {string[]} scripts
 * @property {string | null} text - The object as it was sent, or null to send it again.
 * @property {string[] | null} children - Their ids in the order that was sent.
 * @property {number} round - The last time that it was there.
 */

const SCRIPT_PREFIX = 'script:';
/** More than this would keep the game and the editor busy with looking through them. */
const MAX_OBJECTS = 20_000;
/** How many of the objects in the selected ones are read at a time. */
const MAX_READ = 100;

/**
 * Shows the entities of a running game in the Hierarchy and the Inspector of the editor, for Play in
 * Editor. The editor asks what is new, and gets what is different from the last time. It says at the
 * same time what the user changed.
 */
export class LiveView {
  /** What entities were made from, by the entity. @type {WeakMap<Entity, object>} */
  sources = new WeakMap();
  /** The roots of scenes. @type {Map<Entity, { path: string | null, live: LiveScene }>} */
  scenes = new Map();
  /** Hold entities that are not complete yet. @type {WeakMap<Entity, object | undefined>} */
  incomplete = new WeakMap();
  /** @type {Map<string, Known>} */
  known = new Map();
  /** The ids of what is at the top, in the order that was sent. @type {string[] | null} */
  top = null;
  round = 0;
  /** Where to go on with reading what is in the selected objects. */
  next = 0;
  /** The attributes of all scripts of the project, by their name. */
  schemas = {};
  isFull = false;

  /**
   * Make it before the scene loads.
   * @param {Application} app
   */
  constructor(app) {
    this.app = app;
    this.reading = { app, schemaOf: (name) => this.schemaOf(name) };
    app.on('entities:prepare', (root, settings) => this.incomplete.set(root, settings));
    app.on('entities:add', ({ kind, path, root, objects, entities }) => {
      for (const object of objects) {
        const entity = entities.get(object.id);
        if (entity) this.sources.set(entity, object);
      }
      if (kind !== 'scene' || this.scenes.has(root)) return;
      const settings = this.incomplete.get(root);
      this.incomplete.delete(root);
      const live = new LiveScene(app, root, { objects: [], settings }, path);
      this.scenes.set(root, { path, live });
      root.once('destroy', () => this.scenes.delete(root));
    });
  }

  schemaOf(name) {
    // A script that was changed has new attributes, which only the editor knows of.
    return this.schemas[name]?.attributes ?? this.app.scripts.getSchema(name)?.attributes;
  }

  /**
   * @param {LiveRequest} request
   * @returns {Promise<import('../../../shared/live-game').LiveReply>}
   */
  async answer({ watch = [], edits, resend = [], schemas }) {
    if (schemas) this.schemas = schemas;
    if (edits) await this.apply(edits);
    const start = performance.now();
    for (const id of resend) this.forget(id);
    const reply = this.collect(watch);
    return { ...reply, cost: performance.now() - start };
  }

  /** Sends an object, and the order of what is in it, again. Null stands for the top. */
  forget(id) {
    const known = this.known.get(id);
    if (known) known.text = null;
    this.forgetOrder(id);
  }

  forgetOrder(id) {
    if (id === null) this.top = null;
    const known = this.known.get(id);
    if (known) known.children = null;
  }

  /** What is different from the last time. */
  collect(watch) {
    this.round++;
    const objects = [];
    const orders = [];
    const watched = this.watched(watch);
    let count = 0;

    const visit = (entities, parent, before) => {
      const ids = [];
      for (const entity of entities) {
        if (count >= MAX_OBJECTS) {
          this.warnFull();
          break;
        }
        count++;
        const id = entity.guid;
        let known = this.known.get(id);
        if (known?.round === this.round) continue; // two cannot have the same id
        ids.push(id);
        const isChanged = !known || known.entity !== entity || hasChanged(known, entity, parent);
        if (isChanged || known.text === null || watched.has(entity)) {
          const object = this.read(entity, parent);
          const text = JSON.stringify(object);
          if (known?.text !== text) objects.push(object);
          if (isChanged) {
            known = { ...look(entity, parent), children: known?.children ?? null };
            this.known.set(id, known);
          }
          known.text = text;
        }
        known.round = this.round;
        const children = childrenOf(entity);
        if (children.length > 0 || known.children?.length > 0) {
          known.children = visit(children, id, known.children);
        }
      }
      if (!before || before.length !== ids.length || before.some((id, i) => id !== ids[i])) {
        orders.push({ parent, children: ids });
      }
      return ids;
    };

    this.top = visit(this.topEntities(), null, this.top);
    const removed = [];
    for (const [id, { round }] of this.known) if (round !== this.round) removed.push(id);
    for (const id of removed) this.known.delete(id);
    const name = [...this.scenes.keys()].at(-1)?.name ?? '';
    return { name, objects, orders, removed };
  }

  read(entity, parent) {
    try {
      return readObject(this.reading, entity, parent, this.sources.get(entity));
    } catch (error) {
      // Scripts can put anything into an entity. The others are still shown then.
      console.warn(`Could not read all of "${entity.name}":`, error);
      return { id: entity.guid, name: String(entity.name), parent, components: [] };
    }
  }

  /** What is at the top of the Hierarchy: what is in the scenes, and what scripts put next to them. */
  topEntities() {
    const top = [];
    for (const child of childrenOf(this.app.root)) {
      if (this.scenes.has(child)) for (const entity of childrenOf(child)) top.push(entity);
      else if (!this.incomplete.has(child)) top.push(child);
    }
    return top;
  }

  /**
   * The entities to read again even if they look the same: the selected ones, and what is in them, so
   * copies of them have the values that they have now. That can be a lot, so it takes turns.
   * @returns {Set<Entity>}
   */
  watched(ids) {
    const watched = new Set();
    const inside = [];
    for (const id of ids) {
      const entity = this.app.getEntityFromIndex(id);
      if (!entity || watched.has(entity)) continue;
      watched.add(entity);
      entity.forEach((node) => {
        if (node !== entity && node.c) inside.push(node);
      });
    }
    for (let i = 0; i < Math.min(inside.length, MAX_READ); i++) {
      watched.add(inside[this.next++ % inside.length]);
    }
    return watched;
  }

  warnFull() {
    if (this.isFull) return;
    this.isFull = true;
    console.warn(
      `The Hierarchy only shows the first ${MAX_OBJECTS.toLocaleString('en')} objects of this game.`,
    );
  }

  /**
   * Does in the game what the user did in the editor.
   * @param {LiveEdits} edits
   */
  async apply({ added = [], removed = [], changed = [], orders = [], assets = [] }) {
    for (const { path, contents } of assets) {
      try {
        await this.updateAsset(path, contents);
      } catch (error) {
        console.error(`Could not show a change of ${path}:`, error);
      }
    }
    // The editor hears what became of it, which can be something else.
    for (const { id } of [...added, ...changed]) this.forget(id);
    for (const { parent } of orders) this.forgetOrder(parent);
    if (added.length + removed.length + changed.length + orders.length === 0) return;
    const root = [...this.scenes.keys()].at(-1);
    if (!root) return; // the game is between two scenes
    const { live } = this.scenes.get(root);
    const { before, after } = this.versions({ added, removed, changed, orders });
    const { settings } = live.scene;
    const names = [...added, ...changed.flatMap(({ id }) => after.get(id) ?? [])].flatMap(
      ({ components }) =>
        components.map(({ type }) => type).filter((type) => type.startsWith(SCRIPT_PREFIX)),
    );
    const scripts = {};
    for (const type of names) {
      const name = type.slice(SCRIPT_PREFIX.length);
      const attributes = this.schemaOf(name);
      if (attributes) scripts[name] = { attributes };
    }
    await live.change(
      { name: root.name, settings, objects: [...before.values()] },
      { name: root.name, settings, scripts, objects: [...after.values()] },
    );
    for (const { id } of changed) {
      const entity = this.app.getEntityFromIndex(id);
      if (entity && after.has(id)) this.sources.set(entity, after.get(id));
    }
  }

  /** The objects of the game as they are, and as they are after some edits. By their id. */
  versions({ added, removed, changed, orders }) {
    const edits = new Map(changed.map((edit) => [edit.id, edit]));
    const before = new Map();
    const parents = new Map();
    const children = new Map();
    const place = (id, parent) => {
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(id);
      parents.set(id, parent);
    };
    const visit = (entities, parent, isMoved) => {
      for (const entity of entities) {
        const id = entity.guid;
        if (before.has(id)) continue;
        const source = this.sources.get(entity);
        const isEdited = edits.has(id);
        // Bodies in something that moves go to the place that their object says.
        const moves = isMoved || isEdited;
        before.set(id, this.version(entity, parent, source, isEdited, moves));
        place(id, parent);
        visit(childrenOf(entity), id, moves);
      }
    };
    visit(this.topEntities(), null, false);

    const objects = new Map(before);
    for (const object of added) {
      if (objects.has(object.id)) continue;
      objects.set(object.id, object);
      place(object.id, objects.has(object.parent) ? object.parent : null);
    }
    for (const [id, edit] of edits) {
      const object = before.get(id);
      if (!object) continue; // the game destroyed it
      const { parent } = edit;
      objects.set(id, changeObject(object, edit));
      if (parent === undefined || parent === object.parent || isInside(parents, parent, id))
        continue;
      children.get(object.parent).splice(children.get(object.parent).indexOf(id), 1);
      place(id, objects.has(parent) ? parent : null);
    }
    for (const { parent, children: wanted } of orders) {
      if (children.has(parent)) children.set(parent, arrange(children.get(parent), wanted));
    }

    // Parents come before what is in them, and nothing stays of what was deleted.
    const gone = new Set(removed);
    const after = new Map();
    const add = (ids, parent) => {
      for (const id of ids) {
        if (gone.has(id)) continue;
        const object = objects.get(id);
        after.set(id, object.parent === parent ? object : { ...object, parent });
        add(children.get(id) ?? [], id);
      }
    };
    add(children.get(null) ?? [], null);
    return { before, after };
  }

  /** An object as it is before an edit. Only what the edit is about has to be read. */
  version(entity, parent, source, isEdited, isMoved) {
    const reading = { ...this.reading, isExact: true };
    if (isEdited) return readObject(reading, entity, parent, source);
    const base = source ?? { id: entity.guid, name: entity.name, components: [] };
    if (!isMoved) return base.parent === parent ? base : { ...base, parent };
    const others = base.components.filter(({ type }) => type !== 'transform');
    return { ...base, parent, components: [readTransform(reading, entity, source), ...others] };
  }

  /** Materials and profiles that the game does not use yet are changed once they are loaded. */
  async updateAsset(path, contents) {
    const asset = projectAssets(this.app).find(path);
    if (asset.resource) return updateAsset(this.app, path, contents);
    asset.once('load', () => {
      updateAsset(this.app, path, contents).catch((error) => console.error(error));
    });
  }
}

/** The entities in an entity. It can have other nodes too, such as the parts of a model. */
function childrenOf(entity) {
  const { children } = entity;
  return children.every(({ c }) => c) ? children : children.filter(({ c }) => c);
}

function isInside(parents, id, ancestor) {
  for (let at = id; at; at = parents.get(at)) if (at === ancestor) return true;
  return false;
}

/** Everything about an entity that is looked at each time. The rest is read if the user wants it. */
function look(entity, parent) {
  return {
    entity,
    parent,
    name: entity.name,
    enabled: entity._enabled,
    tags: [...entity.tags.list()],
    components: Object.keys(entity.c),
    scripts: (entity.script?.scripts ?? []).map((script) => script.__scriptType.__name),
    text: null,
    round: 0,
  };
}

/** Like comparing with a new {@link look}, but without making one for each entity all the time. */
function hasChanged(known, entity, parent) {
  if (known.parent !== parent || known.name !== entity.name) return true;
  if (known.enabled !== entity._enabled) return true;
  const { tags, components, scripts } = known;
  const list = entity.tags.list();
  if (list.length !== tags.length) return true;
  for (let i = 0; i < list.length; i++) if (list[i] !== tags[i]) return true;
  let count = 0;
  for (const name in entity.c) {
    if (name !== components[count++]) return true;
  }
  if (count !== components.length) return true;
  const running = entity.c.script?.scripts;
  if ((running?.length ?? 0) !== scripts.length) return true;
  for (let i = 0; i < scripts.length; i++) {
    if (running[i].__scriptType.__name !== scripts[i]) return true;
  }
  return false;
}

/** Brings some items into another order. Those that are not named stay where they are. */
function arrange(items, wanted) {
  const existing = new Set(items);
  const ours = wanted.filter((id) => existing.has(id));
  const named = new Set(ours);
  let next = 0;
  return items.map((id) => (named.has(id) ? ours[next++] : id));
}

/**
 * @param {object} object
 * @param {ObjectEdit} edit
 */
function changeObject(object, { name, enabled, tags, static: isStatic, components = {}, order }) {
  const changed = { ...object };
  if (name !== undefined) changed.name = name;
  if (enabled !== undefined) changed.enabled = enabled;
  if (tags !== undefined) changed.tags = tags;
  if (isStatic === null) delete changed.static;
  else if (isStatic !== undefined) changed.static = isStatic;
  const list = object.components.flatMap((component) => {
    const edit = components[component.type];
    if (edit === null) return [];
    return [edit ? changeComponent(component, edit) : component];
  });
  for (const [type, edit] of Object.entries(components)) {
    if (edit && !componentOf(object, type)) list.push(changeComponent({ type }, edit));
  }
  if (order) {
    const place = ({ type }) => (order.includes(type) ? order.indexOf(type) : order.length);
    list.sort((a, b) => place(a) - place(b));
  }
  return { ...changed, components: list };
}

/** @param {import('../../../shared/live-game').ComponentEdit} edit */
function changeComponent(component, { isNew = false, set = {}, unset = [], attributes }) {
  const changed = isNew ? { type: component.type } : { ...component };
  for (const key of unset) delete changed[key];
  for (const [key, value] of Object.entries(set)) {
    // Null stands for the numbers that stay as they are in the game.
    const isPart = component.type === 'transform' && Array.isArray(value) && component[key];
    changed[key] = isPart ? value.map((item, i) => item ?? component[key][i]) : value;
  }
  if (attributes) {
    changed.attributes = { ...component.attributes, ...attributes.set };
    for (const name of attributes.unset ?? []) delete changed.attributes[name];
  }
  return changed;
}
