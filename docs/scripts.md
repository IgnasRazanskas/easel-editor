# Scripts

Behaviour comes from PlayCanvas scripts in the project. Every script is a component: it is added
to objects in the Inspector, and its attributes are fields there. Easel reads the source of the
scripts without running it, so a script only has to parse; it runs only in the game and in Play.

Put scripts in `src/scripts/` (any folder inside it). New projects register every class exported
from there that extends `Script` (see `src/main.js`). Scripts elsewhere in the project can be added
to objects too, but the Project panel shows them as read-only, and the game has to register them.
For plain code files, external URLs, import maps and load order, see
[Game Settings ▸ Scripts](game-settings.md#scripts).

## Creating a script

In the Project panel, right-click a folder or empty space and choose **New Script**, type a name and
press `Enter` ([the panel](editor.md#project-panel)). Easel writes the file in `src/scripts/` (or
the folder in it that is open) from this template, here for `enemy-spawner`:

```js
import { Script } from 'playcanvas';

/** Describe what this script does. */
export class EnemySpawner extends Script {
  static scriptName = 'enemySpawner';

  /**
   * Units per second. Properties with @attribute are fields in the Inspector, and this text is
   * shown when the mouse is over the field.
   *
   * @attribute
   * @range [0, 10]
   */
  speed = 1;

  /** Runs once, when the object is created. */
  initialize() {
    // this.entity is the object the script is on.
  }

  /** Runs every frame. @param dt The time since the last frame, in seconds. */
  update(dt) {
    // this.entity.translateLocal(0, 0, -this.speed * dt);
  }
}
```

- The file is `<name>.mjs`. If the typed name ends in `.js`, `.mjs`, `.ts` or `.mts`, that is the
  extension; the two TypeScript ones get a template with `dt: number` and `: void`.
- The class is the name with each word capitalized and everything but letters, digits, `_` and `$`
  left out: `enemy-spawner` and `New Script (1)` become `EnemySpawner` and `NewScript1`. A name that
  starts with a digit gets `Script` in front (`Script2dMover`), and `Script` itself becomes
  `CustomScript`, because it would clash with the engine's class. `scriptName` is the class name
  with a lower-case first letter.
- A name needs a letter or a digit, must be a valid file name, and must not be taken. Otherwise
  nothing is written and the user is told why.
- Packages that the project uses can offer other templates, such as **New Network Script** of
  [Multiplayer](packages.md#multiplayer), for a script with rules for all players. They are below **New Script** in the same menus and work
  the same, but the name ends as the template does, such as in `.ts`. If the class would be called like
  something else in the template, it gets `Custom` in front.
- The script is a component right away. With the script's folder already open in Project, select an
  object, then right-click the script and choose **Add to Selected Objects**, or drag the script
  tile straight to the object's Inspector. You can also add it through **Add Component**.
  Double-clicking a script opens it in the code editor instead. New Script never overwrites a file.

## A script

```js
import { Entity, Script, Vec3 } from 'playcanvas';

export class Turret extends Script {
  static scriptName = 'turret';

  /**
   * Shots per second.
   * @attribute
   * @range [0, 20]
   * @step 0.5
   */
  fireRate = 2;

  /**
   * @attribute
   * @type {Entity}
   */
  target;

  /** @attribute */
  aimOffset = new Vec3(0, 1, 0);

  update(dt) {
    if (this.target) this.entity.lookAt(this.target.getPosition());
  }
}
```

- The script's name is `static scriptName`. Without one it is the class name with a lower-case
  first letter (`Turret` → `turret`). The component type is `script:` + the name.
- A property is an attribute when its JSDoc comment has `@attribute`. Static properties are not.
- The type comes from `@type`, the TypeScript type, or the initial value, in that order. The
  initial value is also the default.
- The text of the comment is the attribute's description, shown when the mouse is over its field.
- Attributes of a base class (`class Boss extends Enemy`) are attributes of the script too, also
  when the base class is imported from another file or from a package.
- TypeScript (`.ts`) and JavaScript work alike. Imports between files are followed, including
  the alias `@/` for `src/`.

Classic scripts work as well:

```js
var Spinner = pc.createScript('spinner');
Spinner.attributes.add('speed', { type: 'number', default: 90, min: 0, max: 360, title: 'Speed' });
Spinner.attributes.add('mode', { type: 'string', enum: [{ Slow: 'slow' }, { Fast: 'fast' }] });
Spinner.prototype.update = function (dt) {
  this.entity.rotate(0, this.speed * dt, 0);
};
```

The options read from `attributes.add` are `type`, `default`, `array`, `title`, `description`,
`header`, `space`, `placeholder`, `assetType`, `min`, `max`, `step`, `precision`, `enum` and, for `json`, `schema` (a
list of options objects with a `name` each).

A file with a syntax error, or an attribute whose type cannot be worked out, is reported to the
user as a problem; the other scripts still work.

## Using another script

`entity.script.get(name)` gives a script of an entity by its name, or null if the entity does not have it.
Code editors know its class, so no cast is needed:

```ts
// src/scripts/chair.ts
import { Script } from 'playcanvas';

export class Chair extends Script {
  static scriptName = 'chair';
  sit(): void {}
}

// Inside another Script class
this.entity.script?.get('chair')?.sit(); // `sitt` would be a type error
this.entity.script?.chair?.sit(); // the same
```

- In JavaScript, code editors complete the functions and go to them too, but show type errors only with
  `"checkJs": true` in `tsconfig.json`.
- In games with the package [Multiplayer](packages.md#multiplayer), rules get `Chair[]` from
  `this.app.network.findScripts('chair')` if `Chair` extends `NetworkScript`.
- `get` gives `Script | null`, and `findScripts` gives `NetworkScript[]`, for names that Easel does not
  know, for names in variables, for classic scripts and for classes that are not exported. The same goes
  for a name that two scripts have, because their order decides which one the game uses. Cast then:
  `script.get(name) as Chair | null`.
- A script whose name the script component has itself, such as `move`, `swap`, `create` or `enabled`, has a type with
  `get` only.
- A script with a syntax error keeps its type as long as its class can still be read.
- The type of a script of a package has only its public members.
- Easel writes these types to [`src/easel/scripts.d.ts`](projects.md#autocomplete) when it gets focus. Until
  then, a new script has the type `Script`.

## Attribute types

| Type                   | Written as                                                                          | Default without an initial value |
| ---------------------- | ----------------------------------------------------------------------------------- | -------------------------------- |
| `boolean`              | `flag = false`, `@type {boolean}`                                                   | `false`                          |
| `number`               | `speed = 1`, `@type {number}`                                                       | `0`                              |
| `string`               | `label = ''`, `@type {string}`                                                      | `''`                             |
| `vec2`, `vec3`, `vec4` | `new Vec3(0, 1, 0)`, `Vec3.UP`, `@type {Vec3}`                                      | zeros                            |
| `rgba`                 | `new Color(1, 0, 0)`, `Color.RED`, `@type {Color}`                                  | `[1, 1, 1, 1]`                   |
| `rgb`                  | classic scripts only: `{ type: 'rgb' }`                                             | `[1, 1, 1]`                      |
| `entity`               | `@type {Entity}` or `@type {GraphNode}`                                             | `null`                           |
| `asset`                | `@type {Asset}`, with `@resource texture` to accept one kind                        | `null`                           |
| `curve`                | `@type {Curve}` or `@type {CurveSet}`                                               | the script's own                 |
| `json`                 | a group: `@type {Weapon}` where `Weapon` is an `@interface` class or a TS interface | its fields' defaults             |
| enum                   | a TS `enum`, a const object of values, or a union of literals                       | the first value                  |
| list                   | `number[]`, `@type {Entity[]}`, or an array as the initial value                    | `[]`                             |

The constants `Vec2.ZERO`, `ONE`, `UP`, `DOWN`, `LEFT`, `RIGHT`, the same for `Vec3` with
`FORWARD` (`[0, 0, -1]`) and `BACK`, `Vec4.ZERO` and `ONE`, and `Color.BLACK`, `WHITE`, `GRAY`,
`RED`, `GREEN`, `BLUE`, `YELLOW`, `MAGENTA` and `CYAN` are understood as initial values.

Enums and groups can be imported from other files:

```js
// src/scripts/weapon.mjs
export const WeaponKind = { Sword: 'sword', Bow: 'bow' };

/** @interface */
export class Weapon {
  damage = 10;
  /** @type {WeaponKind} */
  kind = WeaponKind.Bow;
  /** @private */
  secret = 1; // not a field: @private, @ignore and private members are left out
}

// src/scripts/hero.mjs
import { Script } from 'playcanvas';
import { Weapon } from './weapon.mjs';

export class Hero extends Script {
  static scriptName = 'hero';
  /** @attribute */
  weapon = new Weapon(); // json: { "damage": 10, "kind": "bow" }
  /** @attribute @type {Weapon[]} */
  spares = []; // a list of groups
}
```

How each type is stored in a scene is in [Scenes and prefabs](scene-format.md#scripts-scriptname).

## Tags

| Tag                   | Example                             | Effect                                                    |
| --------------------- | ----------------------------------- | --------------------------------------------------------- |
| `@attribute`          |                                     | Makes the property an attribute                           |
| `@type`               | `@type {Entity}`                    | Its type                                                  |
| `@title`              | `@title Fire Rate`                  | The label in the Inspector, instead of the name as words  |
| `@description`        | `@description Shots per second`     | The text shown on hover, instead of the comment           |
| `@header`             | `@header Movement`                  | [A bold heading](#headers-and-spaces) above the field     |
| `@space`              | `@space`                            | [An empty line](#headers-and-spaces) above the field      |
| `@range`              | `@range [0, 20]`, `@range [0]`      | Minimum and maximum of a number                           |
| `@step`               | `@step 0.5`                         | How much a number changes per step                        |
| `@precision`          | `@precision 2`                      | Two decimals, so a step of 0.01, when there is no `@step` |
| `@placeholder`        | `@placeholder Your name`            | Grey text in an empty text field                          |
| `@resource`           | `@resource texture`                 | The asset type an asset attribute accepts                 |
| `@default`            | `@default 5`                        | The default of an accessor that has no initial value      |
| `@visibleif`          | `@visibleif {enabled && count > 1}` | Shows the field only when the condition holds             |
| `@enabledif`          | `@enabledif {!locked}`              | Lets the field be edited only when the condition holds    |
| `@private`, `@ignore` |                                     | Leaves a field out of a group                             |
| `@required`           |                                     | [Has to be set](#required-attributes)                     |
| `@from`               | `@from collider.size`               | [Easel sets it](#values-from-other-components)            |

Conditions use the names of the other attributes of the same script or group, literals, `!`, `&&`,
`||`, `==`, `===`, `!=`, `!==`, `<`, `<=`, `>`, `>=` and parentheses.

Visual Studio Code and the editors built on it [complete these tags](projects.md#autocomplete) after
`@` in a comment.

## Headers and spaces

Group the fields of a script with `@header` and `@space`, and explain each with a description:

```js
// Inside a Script class in src/scripts/player.mjs
/**
 * Units per second.
 *
 * @attribute
 * @header Movement
 */
speed = 5;

/**
 * How high a jump goes, in units.
 *
 * @attribute
 */
jumpHeight = 1;

/**
 * Health at the start.
 *
 * @attribute
 * @space
 * @header Combat
 */
health = 100;
```

In classic scripts they are the options `header`, `space` and `description`:

```js
// After pc.createScript('spinner') in the same file
Spinner.attributes.add('speed', {
  type: 'number',
  header: 'Movement',
  space: true,
  description: 'Degrees per second.',
});
```

- The header is bold text above the field. It belongs to the attribute below it and has no
  description of its own. Write the description of the attribute above the tags, because text on
  the lines after `@header` becomes part of the header.
- `@space` leaves one empty line above the field, above its header if it has one. There is never
  more than one empty line: repeating `@space` adds nothing.
- The description is not written in the panel; it appears when the mouse is over the field.
- Both work on the fields of `json` groups too, and on lists (above the list, not its elements).
- A field hidden by `@visibleif` takes its header and space with it. To keep a header, put it on
  an attribute that is always shown.

## Required attributes

Mark an attribute that must not be forgotten with `@required`, or `required: true` in
`attributes.add`:

```js
// Inside a Script class in src/scripts/turret.mjs
/**
 * The prefab of the bullets.
 *
 * @attribute
 * @type {Asset}
 * @resource json
 * @required
 */
bullet;
```

It works for `entity`, `asset` and `string` attributes and for lists of any type, also for fields
of `json` groups. Other types always have a value, so the tag does nothing on them (nor on enums,
or on a `json` group that is not a list). An attribute is not set when it is `null` or `''`, when
it refers to a deleted object or file, or when it is a list that is empty or has such an element.

- In the Inspector the field is red with **Required** below it. A list has a red title with
  **Required** after it, and an empty list still shows it.
- The [status line and Console](editor.md#status-line-and-console) list each as an error while the
  scene or prefab is open. A double click selects the object.
- **Play** shows a notification naming what is not set in the open scene, such as
  `Required values are not set: Player ▸ Turret ▸ Bullet and 2 more.` The game still starts.
- The game logs an error for each, when it creates the script, also for prefabs spawned at
  runtime: `"Player": the required attribute "bullet" of the script "turret" is not set`. This is
  done by `src/easel/load-scene.js`; a project made before this feature only gets it in Play, not
  in its builds, until it has the new file. A scene or prefab has the mark once it has been saved
  again.

An attribute hidden or disabled by `@visibleif` or `@enabledif` is not required then. The game
cannot check conditions, so it logs nothing for an attribute that has one. There is no check when
building, and no other way to make a value mandatory.

The tag is `@required`, not `@requires`, which code editors suggest too. That one does nothing, and
the Console [warns](projects.md#checking-the-code) about it.

## Values from other components

Mark an attribute with `@from` when it has to agree with the Collider or Rigidbody of the same object.
Easel then works the value out and keeps it right, so nobody types it:

```js
// Inside a Script class in src/scripts/item.mjs
/**
 * How large its Collider is, in metres.
 *
 * @attribute
 * @from collider.size
 */
size = new Vec3(1, 1, 1);

/**
 * Where the middle of its Collider is, seen from this object, in metres.
 *
 * @attribute
 * @from collider.middle
 */
middle = new Vec3();

/**
 * Its weight in kilograms.
 *
 * @attribute
 * @from rigidbody.mass
 */
mass = 5;
```

| Source            | Type     | Value                                                                                                                 |
| ----------------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `collider.size`   | `vec3`   | Width, height and depth of the box around the [Collider](physics.md#collider)                                         |
| `collider.middle` | `vec3`   | The middle of that box, from the position of the object. It includes the collider's `offset`                          |
| `rigidbody.mass`  | `number` | The `mass` of the [Rigidbody](physics.md#rigidbody). If that is `0`, what the shape weighs, or `1` without a Collider |

- `size` and `middle` are in metres along the object's own axes: they include its scale and that of its
  parents, but not its rotation. Do not multiply them by the scale again.
- All shapes work. For `convex-hull` and `triangle-mesh` it is the box around the vertices of the mesh.
- Values are rounded to 4 decimals. `@range` does not limit them.
- They change in the same undo step as the collider, mesh, mass or scale they follow. During a drag they
  change when it ends.
- Only the Collider and Rigidbody of the same object count, not those of its children. Without that
  component, the value stays as it is and can be typed.

**In the Inspector** the field is locked and has a link button at its right. Click the button to set the
value by hand, and again to follow the component. By hand, the scene file lists the attribute in
[`manual`](scene-format.md#scripts-scriptname) of the script.

**In files and games** it is a plain value in `attributes`. The game does not calculate anything: it costs
nothing there, and it does not follow what scripts change while the game runs. Easel corrects old values
in a scene or prefab when it is opened, which then has to be saved. It does not correct files that are not
open, also not in a build. So when you write a scene or prefab by hand, write the right value as well: for a
box of `"size": [1, 2, 1]` on an object with the scale `[2, 2, 2]`, that is `[2, 4, 2]`.

There are no other sources, and the tag does nothing but report a problem on an attribute of another type,
on a list and in a `json` group. `attributes.add` of classic scripts and components of packages do not have it.
Buttons of your own in the Inspector of a script are not possible; a package can add a
[section](editor-packages.md#inspector) with buttons.

## In the Inspector

Labels are the `@title`, or the attribute's name as words (`fireRate` → **Fire Rate**).

| Type                   | Field                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `boolean`              | A checkbox                                                                                                |
| `number`               | A number, within the range; drag its label to change it                                                   |
| `string`               | A text field                                                                                              |
| `vec2`, `vec3`, `vec4` | X / Y (/ Z / W) numbers                                                                                   |
| `rgb`, `rgba`          | A color picker                                                                                            |
| enum                   | A list of the choices                                                                                     |
| `entity`               | A field with a name; drag an object or prefab onto it, or click it to choose from **Scene** or **Assets** |
| `asset`                | A [field](editor.md#inspector) for files of the accepted type: drag one onto it, or click to search       |
| `json`                 | A foldout with the group's fields                                                                         |
| list                   | A foldout with **Element 0**, **Element 1**…, a button to remove each and one to add                      |
| `curve`                | A graph that opens the [curve editor](#curves)                                                            |

When several objects with the same script are selected, the fields edit all of them.

A prefab is a file like any other to an `asset` attribute: without `@resource`, or with
`@resource json`, the attribute takes a `*.prefab.json` file.

## Prefabs in entity attributes

An `entity` attribute holds an object of the scene or a **prefab** of the project. A scene file
stores a prefab as its path below `public/`:

```json
{ "type": "script:spawner", "attributes": { "enemy": "prefabs/Enemy.prefab.json" } }
```

The script gets an `Entity` that stands for the prefab. It is disabled, not in the scene and has no
components or children, so only these are of use: `name` (that of the prefab's root), `prefab` (its
path) and `instantiate(options)`, which adds the prefab like `addPrefab` and resolves to the new
entity. The options are `parent`, `position` and `prepare`. Do not use `clone()` for this.

```js
import { Script, Entity, Vec3 } from 'playcanvas';

export class Spawner extends Script {
  static scriptName = 'spawner';

  /**
   * @attribute
   * @type {Entity}
   */
  enemy;

  async initialize() {
    await this.enemy.instantiate({ position: new Vec3(0, 0, 5) });
  }
}
```

In TypeScript, cast it: `this.enemy as EaselPrefabReference`, a type in `src/easel/types`. Objects
in a prefab can name other prefabs, also their own. Changes to a prefab reach a reference with the
next Play. A project made before this needs the `src/easel/` of a current Easel for Build Game and
`npm run dev`, see [Loading scenes](projects.md#loading-scenes-in-code); without it the attribute is
empty there, though Play works.

## Curves

Click the graph to edit a value over time. **Add Key** inserts a point halfway across the
widest gap at the current curve value. Double-click the graph to insert at the pointer.
Click a point to select it, drag it or type **Time** and **Value**. **Remove** deletes the
selected key while at least one other remains. A drag counts as one undo step. **Channel**
chooses a curve in a set. **Interpolation** applies to all channels. When selected objects
differ, the graph button shows a dash. Editing applies the active object's edited curve
or set to all of them.

```js
// Inside a Script class in src/scripts/pulse.mjs, with Curve and CurveSet imported from playcanvas
/** @attribute */
size = new Curve([0, 0, 0.5, 2, 1, 0]);
/** @attribute */
offset = new CurveSet([0, 1], [0, 0, 1, 2]);
```

In the script component's `attributes` in a scene or prefab, both have schema
`{ "type": "curve" }`. PlayCanvas makes the first a `Curve` and the second a `CurveSet`.
Use `this.size.value(0.5)` for a number or `this.offset.value(0.5)` for an array.

```json
{
  "size": { "type": 1, "keys": [0, 0, 0.5, 2, 1, 0] },
  "offset": {
    "type": 1,
    "keys": [
      [0, 1],
      [0, 0, 1, 2]
    ]
  }
}
```

`keys` alternates time (0 to 1, strictly increasing) and finite value. A set has one such
list per channel. Empty curves give zero. `type` is Linear (0), Smoothstep (1, the constructor
default), Spline (4) or Step (5). Classic scripts can give this same object as `default`.
For a set, use nested arrays or separate arrays in `new CurveSet`, or a channel count
from 1 to 64 to start with empty curves. The editor keeps the number of channels fixed.
If Easel cannot read a single attribute's initializer, it leaves the value out until edited,
so the script's initializer still runs. Editing starts from a Smoothstep from 0 to 1
(one channel for a declared `CurveSet`). **Add Element** uses that same starting curve
for an empty list and copies the last curve for later entries.
