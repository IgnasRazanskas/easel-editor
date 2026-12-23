# Claude Code

In the **Claude Code** panel, Claude works on the open project: it builds scenes and prefabs, writes
scripts and UI, plays the game and fixes the errors it finds. It is like the Claude Code extension of
VS Code, but it also knows and changes what is open in the editor.

The panel runs the [Claude Code](https://code.claude.com/docs/en/setup) program that is installed on
the computer, with the login of the user. So it uses their Claude plan, not an API key: Easel leaves
`ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` out of the environment of the program. Easel has no
account of its own and sends nothing itself.

## Getting it ready

1. Install Claude Code and run `claude` once in a terminal to sign in.
2. Open the panel with **View ▸ Claude Code** (`Ctrl+Shift+L`, `Cmd+Shift+L` on macOS).

Easel looks for `claude` on the `PATH` and in the folders where its installers put it, such as
`~/.local/bin`. If it is not there, the panel says so, with a link to the installation page and
**Look Again**. It also looks again when the editor window gets the focus.

## The panel

It is closed at first. The menu item and shortcut open it as a tab beside the Inspector, or bring it
to the front, and move the keyboard to the message. **Add Tab ▸ Claude Code** on the right-click menu
of a tab opens the closed panel [on that bar](editor.md#arranging-the-panels). Its place is saved as `claude` in
`easel.layout`.

```
┌ Inspector ─ Claude Code ───────────────────────┐
│ ✦ Make a door…  [Chats] [History] [+ New Chat] │
├────────────────────────────────────────────────┤
│                    Make a door that opens when │
│                    the player comes near       │
│             ⟲ Before  ✓ After  2 files changed │
│ ▾ ✎ Write  src/scripts/door.mjs              ✓ │
│     + import { Script } from 'playcanvas';     │
│ ▸ ⬡ Create objects  Door                     ✓ │
│ ▸ ▶ Play the scene                           ✓ │
│ The door slides up within 3 m …                │
│ Claude waits for your answer.                  │
├────────────────────────────────────────────────┤
│ Claude asks for permission: Run npm install    │
│ [If not, what should Claude do instead?      ] │
│ [Allow] [Allow for This Chat] [Deny]           │
├────────────────────────────────────────────────┤
│ ◎ Main · Player                                │
│ [What should Claude do?                      ] │
│ ✦[Default model ▾] ◔[Default effort ▾]         │
│ ⛨[Ask before edits ▾]                 [■ Stop] │
└────────────────────────────────────────────────┘
```

- In a narrow panel, **Chats** and **History** show only their icons.
- A new chat says that Claude changes the open scene, makes prefabs, writes scripts and UI and plays
  the game, and lists the latest chats.
- `Enter` sends the message and `Shift+Enter` starts a new line. The line above the message shows the
  scene or prefab that is open and what is selected, which Claude is told with it.
- Replies appear while they are written, as formatted text. Web links open in the browser, and links
  to files of the project in the [code editor](projects.md#code-editor).
- Each thing Claude does is a card with an icon for the tool, such as a pencil for a change of a
  file or a triangle for Play. At its right is a spinner while it works, a green check when done, a
  red cross when it failed and a square when it was stopped. Click it for the details and the result.
  Changes of files are open at once, with removed lines in red and added lines in green, and **Open in
  Code Editor**. A plan ticks off its steps. **Thinking** opens what Claude thought, if the program
  tells it.
- **Stop** (`Esc` in the panel) ends what Claude is doing. What it did until then stays.
- A message that starts with `/`, such as `/compact`, is a command of Claude Code. Those that need a
  terminal, such as `/login`, do not work here.

Copy, Delete and the other [shortcuts for objects](editor.md#shortcuts) do nothing to objects while
the panel has the focus.

### Model, effort and edits

The three lists below the message are for the open chat. A change counts from the next message.

| List   | Choices                                                                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------ |
| Model  | **Default model**, or a model of the plan. Until the first message: Fable, Opus, Sonnet and Haiku            |
| Effort | **Default effort**, **Low**, **Medium**, **High**, **Extra high** or **Maximum effort**; those the model has |
| Edits  | **Ask before edits** (at first) or **Edit without asking**, for files such as scripts                        |

The default model and effort are those of the user's Claude Code settings. New chats begin with the
model and effort chosen last, which are saved in local storage under `easel.claude`, and always with
**Ask before edits**.

### Permissions and questions

Claude asks above the message before it runs a command, opens a web page or, with **Ask before
edits**, changes a file. The request shows the command or the change.

- **Allow** allows it once.
- **Allow for This Chat** also allows the like until the program of the chat ends: when the editor
  closes, when another chat gets a message, or after a change of the model, effort or edits.
- **Deny** does not. What is written in the field above the buttons tells Claude what to do instead.

Reading files and the [tools of Easel](#what-claude-can-do-in-the-editor) need no permission. When
Claude has a question, it is shown with its choices and a field for another answer. If the panel is
closed or behind another one, a notification says that Claude waits.

The settings of Claude Code count too: those of the user in `~/.claude/`, and `.claude/` and
`CLAUDE.md` in the project, with their permission rules, hooks and MCP servers. So send messages only
in projects you trust, as with Play.

### Chats

**Chats** lists the chats of the project, the latest first. Click one to read it or go on with it, or
the trash can next to it to delete it. A new chat shows the latest five. Chats can be continued after a
restart of Easel. Several can work at the same time; each does one message at a time.

Closing the window or opening another project stops Claude.

### History

Easel keeps a version of the whole project from just before each message and from after Claude was
done with it, so you can go back, and forward again. It does not need Git.

- Below each message are **Before** and **After**, and how many files were changed; point at that for
  their names. **After** is missing while Claude works, if no file was changed, and if Easel was closed
  before Claude was done.
- **History** at the top of the panel is a timeline with the messages of all chats, the latest first,
  with the same buttons and the names of the changed files. A filled dot marks what the saved files of
  the project are now.
  If it was changed since the last message, **Now, with changes since the last message** is on top.

```
┌ History ─────────────── [Chats] [History] [+ New Chat] ┐
│ Keep the last [10 messages ▾]  1.8 MB used             │
│                                       [🗑 Clear History] │
│ ● Make it red                                 just now │
│ │ [⟲ Before] [✓ After]                                 │
│ │ ▸ 1 file changed                                     │
│ ○ Make a door that opens                 5 minutes ago │
│   [⟲ Before] [⟲ After]                                 │
│   ▸ 2 files changed                                    │
└────────────────────────────────────────────────────────┘
```

Click a version and then **Go to This Version**. All files become what they were then: scenes,
prefabs, scripts, assets and settings, **including what the user changed**, not only what Claude did.
New files are deleted and deleted ones come back. The editor first saves what is open and leaves
prefab mode, then shows the open scene as it was, without its undo history. If the project is not like
any version, it is kept first, as **Before you went to another version**, so nothing is lost.

The chat itself stays. Claude is told with the next message that the files are different, and the chat
of that message says that you went back.

It is not possible to go back while Claude works in any chat, nor while the open scene has changes and
no file yet.

- **Keep the last** is for how many messages there are versions: 5, **10** (at first), 20, 50, 100 or
  none. The oldest are deleted when the next message is sent. It is saved for each project. Going back
  to a project that is not like any version adds an entry, which counts too.
- **Clear History** asks, and then deletes all versions. The project and the chats stay as they are.
- The space that all versions take is shown next to it. The first version copies the project, without
  what is listed below; after that only files that changed take space, and text is compressed.

These are not in the versions, so going back leaves them as they are:

- files larger than 50 MB;
- `node_modules/`, `dist/`, `build/`, `out/`, `coverage/`, `server/target/` and builds of the game. If
  `package.json` was changed, run `npm install` after going back;
- folders whose names start with a dot, such as `.git/` and `.claude/`, but `.easel/project.json` and
  `.easel/packages.json` are in them;
- the files of [linked packages](packages.md), which other projects use too;
- changes of a new scene that was never saved, as it has no file.

A file that another program uses or protects cannot be changed. The panel then names it, and the rest
of the project does go back.

## What Claude can do in the editor

With every message Claude is told the open scene or prefab with its objects, the selection and, when
it changed, the scenes, scripts, prefabs, assets and packages of the project. Besides the files of the
project, it has these tools of Easel:

| Tools                                                                                                                    | What they do                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `get_scene`, `get_objects`, `get_project`, `get_component_types`, `read_docs`                                            | Look at the open scene, the project, the components there are and this documentation                                         |
| `create_objects`, `create_ui`, `update_objects`, `move_objects`, `duplicate_objects`, `delete_objects`, `select_objects` | Change or select objects of the open scene or prefab, with their components                                                  |
| `place_objects`                                                                                                          | Place objects with the [Transform actions](editor.md#transform-actions), such as at the Scene view's camera or on the ground |
| `create_prefab`, `apply_to_prefab`, `open_prefab`, `close_prefab`                                                        | Make and change prefabs                                                                                                      |
| `create_scene`, `open_scene`, `update_scene_settings`, `save`                                                            | Work with scenes                                                                                                             |
| `play`, `read_console`, `stop_play`                                                                                      | Play the open scene, read errors, warnings and logs, and close the Play windows it opened                                    |
| `add_server`                                                                                                             | Add a [multiplayer server](multiplayer.md#the-server) to the project                                                         |

Changes of the scene go through the editor and show at once.

The tools with which Claude edits files are turned off for `*.scene.json`, because the editor has the
scene open. Scripts, materials, animation graphs, UI and settings it writes as files, and the editor
shows them right away.

### Saving and Undo

What Claude does is saved, and **cannot be undone** with `Ctrl+Z`; go back with the
[history](#history) instead. Sending a message saves the open scene and prefab, which can still be
undone. While Claude works, the editor saves and then clears the undo and redo history:

- after each tool of Claude that changes the scene or a prefab, creates a scene, saves, or adds a
  multiplayer server;
- after each change of a file and each command of Claude that succeeded. A command counts even if it
  only reads, such as `git status`.

Looking, selecting, opening and playing do neither. Saving writes the open scene and, in
[prefab mode](editor.md#prefab-mode), the open prefab, **including unsaved changes of the user**. The
history that is cleared includes the user's own steps, that of the scene and that of the open prefab.

A new scene that has no file yet is not saved, and Easel does not ask where to save it: the history is
kept then, and Claude asks the user to save the scene with **File ▸ Save**. The history is also kept
when saving fails, which a notification tells.

The [history](#history) only has the last messages. To keep a version for good, commit it with
[version control](version-control.md).

Easel also gives Claude instructions: values that someone will want to adjust become
[script attributes](scripts.md) and internal ones stay in code, reusable things become prefabs,
hierarchies are sensible, and UI follows the [structure of `src/ui/`](ui.md). To add rules for a
project, write them in `CLAUDE.md` in its folder.

## Where chats are saved

Each chat is a file `.easel/chats/<id>.json`. `.easel/chats/.gitignore` contains `*`, so chats are not
in version control. Easel writes these files; there is no need to edit them:

```json
{
  "version": 1,
  "id": "0b8f8a52-5f0c-4f0b-9a53-0d6a4a1f7c11",
  "title": "Make a door that opens",
  "created": 1767000000000,
  "updated": 1767000300000,
  "sessionId": "6f1c2d1e-8a55-4a0e-b1a5-3f0f4d0c9b22",
  "options": { "model": null, "effort": null, "edits": "ask" },
  "items": [{ "id": "…", "kind": "user", "text": "Make a door that opens" }]
}
```

- `model` and `effort` are `null` for the defaults. `effort` is `"low"`, `"medium"`, `"high"`,
  `"xhigh"` or `"max"`, and `edits` is `"ask"` or `"accept"`.
- `items` is what the panel shows: `kind` is `"user"`, `"assistant"`, `"thinking"`, `"notice"` or
  `"tool"`. Results of tools are cut off after 8,000 characters.
- `sessionId` is the conversation of Claude Code, which keeps what Claude remembers in `~/.claude/`.
  If it is gone there, for example because the project was moved to another folder or computer, the
  chat goes on, but Claude does not remember what was said before. The panel says so.
- `"wentBack": true` is there after going to another version, until Claude was told.
- Deleting a chat deletes this file, but not the conversation in `~/.claude/`, nor the versions of the
  project from its messages.

The versions of the [history](#history) are in `.easel/snapshots/`, also with a `.gitignore` that
contains `*`. Do not edit it; it can be deleted while the project is closed, which clears the history.

- `history.json` has the `limit` and the `entries`, the oldest first, each with its `message`, the
  `before` and `after` version and the `changed` files.
- `contents/` has the contents of files and the lists of files that versions are made of, named by the
  SHA-256 of what is in them, with `.gz` if compressed. The same contents are there only once.
- `stamps.json` has the times of files, so that only changed files are read.

## What it cannot do yet

- Messages are text only: no images or files can be attached. Name a file by its path instead.
- A message cannot be sent while Claude works on the last one. Stop it, or wait.
- Claude cannot see the Scene view or the game, press keys in it, or bake lightmaps.
- Claude cannot import models, or move, rename and delete assets so that scenes keep using them. That
  is done in the [Project panel](editor.md#project-panel).
- Chats cannot be renamed or searched. Going back in the history changes the files, but not what was
  said: Claude still remembers the messages after it.
- The history cannot take back a single file or compare versions. [Version
  control](version-control.md) compares with commits.
- Claude cannot go back in the history itself; that is up to the user.
