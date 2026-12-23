# Multiplayer

A multiplayer game has one server and any number of games that connect to it. The server is a
program of its own: it runs no PlayCanvas and needs no graphics card. It keeps the list of players,
spawns objects, simulates [physics](physics.md) with Rapier and tells every game what changed. The
games show that, and send what their player does.

Three things make a game multiplayer:

1. Objects that all players share get a [Network Object](#network-object) component.
2. Scripts use [`entity.network`](#in-scripts) for who owns an object, its variables and calls.
3. A menu or script calls [`app.network.connect()`](#connecting) or `app.network.host()`.

A game that is not connected runs as if there was no network, and simulates everything itself.

## Network Object

Select an object and choose **Add Component ▸ Network ▸ Network Object**. It works on objects of a
scene, which all players then see in the same state, and on the root of a prefab that the server
spawns, such as a player. A Network Object on a child of a spawned prefab is ignored.

```json
{ "type": "network-object", "authority": "owner", "behaviour": "player" }
```

| Control and field              | Default    | Meaning                                                                                                                 |
| ------------------------------ | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| Authority (`authority`)        | `"server"` | Who moves the object and sets its variables: **Server** (`"server"`), or **Owner** (`"owner"`), the player that owns it |
| Behaviour (`behaviour`)        | `""`       | Name of the Rust code that the server runs for the object. Empty for none                                               |
| Sync Position (`syncPosition`) | `true`     | Whether its position is sent                                                                                            |
| Sync Rotation (`syncRotation`) | `true`     | Whether its rotation is sent                                                                                            |
| Sync Scale (`syncScale`)       | `false`    | Whether its scale is sent. Colliders keep the size they had at first                                                    |

`"enabled": false` leaves the component out of the game.

Choose the authority by who may be trusted:

- **Server** for what all players share or what must not be cheated with: crates, doors, projectiles,
  enemies, health. The server simulates its Rigidbody or moves it in code.
- **Owner** for what must react at once to its player, usually the character. The game of the owner
  simulates it as in a single-player game and sends where it is. A modified game can send anything.

In all other games the object follows what the network says, about 0.1 seconds late so that it moves
smoothly. Its physics body is kinematic there: it pushes other bodies and is not pushed. Do not move
such an object in a script, and do not call `applyForce`, `move` or `jump` on it.

The server can teleport an object with authority **Owner** too, for example to respawn a player. The
game of the owner puts it there at rest, and goes on from there.

An object of the scene has its state from the server while connected, and is hidden if the server
despawned it. After disconnecting it stays where it is and is simulated by the game again.

## In scripts

`this.entity.network` is there when `initialize` runs, on every entity with an enabled Network Object.

```js
// src/scripts/player.mjs, on the root of the player prefab with "authority": "owner"
import { Script, KEY_W } from 'playcanvas';

export class Player extends Script {
  static scriptName = 'player';

  initialize() {
    const { network } = this.entity;
    this.showHealth(network.vars.health ?? 100);
    network.on('var:health', (value) => this.showHealth(value));
    network.on('rpc:wave', () => this.entity.anim?.setTrigger('wave'));
  }

  update(dt) {
    const { network } = this.entity;
    if (!network.isOwner) return; // another player's character moves by itself
    if (this.app.keyboard.isPressed(KEY_W)) {
      this.entity.physics.character.move({ x: 0, y: 0, z: -4 * dt });
    }
  }

  showHealth(health) {
    console.log(this.entity.name, health);
  }
}
```

| Of `entity.network`    | Meaning                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| `isOwner`              | Whether the object belongs to this player. Also true offline. Use it for input and cameras        |
| `hasAuthority`         | Whether this game moves it and sets its variables: offline, or its owner with authority **Owner** |
| `isSpawned`            | Whether the server knows it                                                                       |
| `id`, `owner`          | The number of the object, and the id of the player it belongs to. 0 for none                      |
| `vars`                 | Its variables, by name. Only read them                                                            |
| `set(name, value)`     | Sets a variable, or several with `set({ health: 90, armor: 5 })`. Needs `hasAuthority`            |
| `call(name, args, to)` | Calls code elsewhere ([Calls](#calls))                                                            |
| `sendInput(data)`      | Tells the server what the owner holds down ([Input](#input-for-the-server))                       |
| `teleport()`           | After putting the entity somewhere else at once, so that others do not see it slide there         |

Its events are listened to with `entity.network.on(name, callback)`:

| Event        | Arguments        | When                                                                |
| ------------ | ---------------- | ------------------------------------------------------------------- |
| `var:<name>` | value, old value | That variable changed                                               |
| `vars`       | list of names    | One or more variables changed                                       |
| `rpc:<name>` | args, from       | Someone called it. `from` is the id of the player, 0 for the server |
| `owner`      | new id, old id   | It belongs to another player now                                    |
| `spawn`      | —                | The server spawned it. For prefabs before `initialize`, so use that |
| `despawn`    | —                | It is about to go away, or the game disconnected                    |

### Variables

Variables are the state of an object, such as health, a team or whether a door is open. A player who
joins later gets them too. Values are anything that JSON can hold; a list or object is replaced as a
whole. They are sent about 20 times a second, and only the newest value of each arrives. Read `vars`
in `initialize`, and listen to `var:<name>` for changes.

### Calls

Calls are for what happens once, such as a shot or a wave. Players who join later do not get them.
They arrive in order, also with respect to variables. `args` is anything that JSON can hold.

| `to`                 | Who gets it                                           |
| -------------------- | ----------------------------------------------------- |
| `'server'` (default) | The behaviour of the object on the server             |
| `'all'`              | The scripts of the object in all games, also this one |
| `'others'`           | Those in all other games                              |
| `'owner'`            | Those in the game of its owner                        |

Only the owner of an object with authority **Owner** can call `'all'`, `'others'` and `'owner'`; the
server drops those of others. `app.network.call(name, args)` calls the game itself on the server, for
what is not about one object, such as a chat message.

Offline, `'all'` and `'owner'` call the scripts of this game, and `call` returns `false` for the rest.

### Input for the server

For a character with authority **Server**, the owner sends what it holds down, and the behaviour on
the server moves it. The player then sees the character react after the time a message takes to the
server and back: there is no prediction yet.

```js
if (network.isOwner) network.sendInput({ x: right - left, z: back - forward });
```

Call it every frame. Only the newest input counts and older ones can get lost, so use `call` for what
happens once, such as a jump.

## Connecting

`this.app.network` in a script (`pc.app.network` in a classic script) is the connection of the game.
It is there before the first script starts, and does not connect by itself.

```js
try {
  await this.app.network.connect('ws://localhost:7777', { name: 'Ada', data: { color: 'red' } });
} catch (error) {
  console.warn(error.message); // such as "The game is full."
}
```

| Of `app.network`            | Meaning                                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `connect(address, options)` | Joins a server. Resolves when all its objects are there. Options: `name` (`"Player"`) and `data` (null), which the server and all players get |
| `disconnect()`              | Leaves. Spawned prefabs go away                                                                                                               |
| `state`                     | `'offline'`, `'connecting'` or `'online'`. `isOnline` is true for the last                                                                    |
| `playerId`, `players`       | This player's id, and a `Map` of all players by id: `{ id, name, data }`                                                                      |
| `call(name, args)`          | Calls the game on the server                                                                                                                  |
| `find(id)`                  | The entity of a network id, or null                                                                                                           |
| `time`, `latency`           | The clock of the server in seconds, and the seconds that a message there and back takes                                                       |
| `interpolation`             | Seconds that objects of others are shown late. `null`, the default, is twice the send interval of the server                                  |
| `scene`                     | The scene that the server runs                                                                                                                |

Events of `app.network`: `connected`, `disconnected` (reason), `playerjoin` and `playerleave` (player),
`spawn` and `despawn` (entity), and `rpc:<name>` (args, from) for calls of the server to all games.

An address without `ws://` in front gets it. Without an address, `connect()` uses
`VITE_EASEL_SERVER` from a `.env` file of the project, or port 7777 of the computer that served the
page, which is right for Play and for [phones](projects.md#testing-on-a-phone). A page that was opened
with `https` can only connect to `wss://` addresses, as browsers demand.

The game loads its scene itself, as in single player. Load the scene that the server runs; objects
are matched by their `id` in the scene file, so both need the same version of it.

A project made with an older Easel needs the current files of
`src/main/projects/template/src/easel/` in its `src/easel/` ([The game](projects.md#the-game)). Play
always has `app.network`. A game with its own startup code calls `initNetwork(app)` from
`src/easel/network.js` before it loads a scene.
