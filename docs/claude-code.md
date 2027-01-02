# AI Code

In the **AI Code** panel, Claude or ChatGPT works on the open project: it builds scenes and prefabs,
writes scripts and UI, plays the game and fixes the errors it finds. It is like the extensions of
Claude Code and Codex for VS Code, but it also knows and changes what is open in the editor.

The panel runs a program that is installed on the computer, with the login of the user. So it uses
their own plan, not an API key: Easel leaves the variables with keys out of the environment of the
program. Easel has no account of its own and sends nothing itself.

| AI          | Program                                              | Command  | Sign in with  | Left out of the environment                 |
| ----------- | ---------------------------------------------------- | -------- | ------------- | ------------------------------------------- |
| **Claude**  | [Claude Code](https://code.claude.com/docs/en/setup) | `claude` | `claude`      | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` |
| **ChatGPT** | [Codex](https://developers.openai.com/codex/cli)     | `codex`  | `codex login` | `OPENAI_API_KEY`, `CODEX_API_KEY`           |

One of the two is enough. With both, the user [chooses for each chat](#claude-or-chatgpt). In these
docs, "the AI" is whichever of them a chat is with.

## Getting it ready

1. Install Claude Code or Codex and sign in once with the command in the table. For ChatGPT, the
   Codex extension for VS Code also works. Sign in with ChatGPT in the extension.
2. Open the panel with **View ▸ AI Code** (`Ctrl+Shift+L`, `Cmd+Shift+L` on macOS).

Easel looks for `claude` and `codex` on the `PATH` and in the folders where their installers put them,
such as `~/.local/bin`. If it cannot find a standalone Codex, it checks the `openai.chatgpt` entry in
`~/.vscode/extensions/extensions.json`. It uses the copy for this computer in that extension, for
example `bin/windows-x86_64/codex.exe` on 64-bit Intel or AMD Windows.
If neither program is there, the panel says so, with links to the installation pages
and **Look Again**. It also looks again when the editor window gets the focus, for as long as one of
them is missing.

## The panel

It is closed at first. The menu item and shortcut open it as a tab beside the Inspector, or bring it
to the front, and move the keyboard to the message. **Add Tab ▸ AI Code** on the right-click menu
of a tab opens the closed panel [on that bar](editor.md#arranging-the-panels). Its place is saved as `claude` in
`easel.layout`.

```
┌ Inspector ─ AI Code ───────────────────────────┐
│ ✦ Make a …  [💬] [☑] [⟲] [+ New Chat]          │
├────────────────────────────────────────────────┤
│                    Make a door that opens when │
│                    the player comes near       │
│             ⟲ Before  ✓ After  2 files changed │
│ ▾ ✎ Write  src/scripts/door.mjs              ✓ │
│     + import { Script } from 'playcanvas';     │
│ ▸ ⬡ Create objects  Door                     ✓ │
│ ▸ ▶ Play the scene                           ✓ │
│ The door slides up within 3 m …                │
│ ◔ Tokens: 12.3K new · 180K cached · 2.1K wri…  │
│ Claude waits for your answer.                  │
├────────────────────────────────────────────────┤
│ Claude asks for permission: Run npm install    │
│ [If not, what should Claude do instead?      ] │
│ [Allow] [Allow Similar]                        │
│ [Allow All in This Chat] [Deny]                │
├────────────────────────────────────────────────┤
│ Queued  Add a window next to the door       🗑 │
├────────────────────────────────────────────────┤
│ ◎ Main · Player                                │
│ [What should Claude do?                      ] │
│ ✺[Claude ▾] ✦[Default model ▾]                 │
│ ◔[Default effort ▾] ⛨[Ask before edits ▾]      │
│                             [■ Stop] [➤ Queue] │
└────────────────────────────────────────────────┘
```

- At the top are the icon of the AI that the open chat is with, its title, **Chats**,
  [**Tasks**](#tasks), [**History**](#history) and **New Chat**. In a panel that is at most 480 pixels
  wide, all but the last show only their icons.
- While **Chats**, **Tasks** or **History** is shown, an arrow with the title of the open chat, such as
  **← Make a door**, is in the place of the icon and the title. It goes back to that chat, as `Esc` in
  the panel and a second click on the highlighted button do. For a chat without a message it says
  **← New chat**, and what was written there is kept.
- A new chat says that the AI changes the open scene, makes prefabs, writes scripts and UI and plays
  the game, and lists the latest chats.
- `Enter` sends the message and `Shift+Enter` starts a new line. The line above the message shows the
  scene or prefab that is open and what is selected, which the AI is told with it.
- While the AI works or waits for an answer, **Queue** replaces **Send**. Click **Queue** or press
  `Enter` to add another message. Each chat runs its queued messages one at a time, in order, even
  when you switch chats. Answer permission requests and questions on their cards.
- Each **Queued** row above the message box has a trash can (**Delete queued message**). Once the
  message starts, it moves into the chat and can only be stopped. **Stop** or `Esc` ends the current
  message and lets the next one start. The queue also continues after an error, but not after the
  [usage limit](#usage-limit).
- Queued messages keep the scene, selection and project description from when you queued them.
  The chat's model, effort and permissions apply when each message starts. Only then does it enter
  the chat file and [History](#history). The queue is kept in memory until the project closes or
  the chat is deleted.
- A draft stays in the message box after Easel is closed or reloaded, until it is sent, queued or deleted.
  There is one for the panel, whichever chat is open. It is remembered for each user and project, as the text
  `chatDraft` in [`.easel/user.json`](projects.md#settings-in-easel), which is not in version control.
- Replies appear while they are written, as formatted text. Web links open in the browser, and links
  to files of the project in the [code editor](projects.md#code-editor).
- Each thing the AI does is a card with an icon for the tool, such as a pencil for a change of a
  file or a triangle for Play. At its right is a spinner while it works, a green check when done, a
  red cross when it failed and a square when it was stopped. Click it for the details and the result.
  Changes of files are open at once, with removed lines in red and added lines in green, and **Open in
  Code Editor**. A plan ticks off its steps. **Thinking** opens what the AI thought, if the program
  tells it.
- Below each answer are the **tokens** it took, in all of its steps together: **new** ones, read for the
  first time, **cached** ones, read again for a small part of the price, and **written** ones, with what
  the AI thought. The tooltip has the exact numbers. They come from the program and are kept with the
  chat. With Claude, those of subagents are not in them. Answers from before Easel showed this, those
  that the program did not get to finish and commands that need no AI have no such line.
- When a chat is done with its message and nothing is queued in it, also after an error, the taskbar button of
  Easel lights up until its window is used again. On macOS, the icon in the Dock bounces. This happens only
  while another window is used, and not after **Stop** or while the chat waits for the
  [usage limit](#usage-limit) or an answer. For the [task list](#tasks), it happens once, when the list has
  ended. There is no setting for it.
- **Stop** (`Esc` in the panel while the chat is shown) ends what the AI is doing. What it did until then stays.
- With Claude, a message that starts with `/`, such as `/compact`, is a command of Claude Code. Those
  that need a terminal, such as `/login`, do not work here. With ChatGPT, `/compact` is the only
  command; every other message is sent as text.

Copy, Delete and the other [shortcuts for objects](editor.md#shortcuts) do nothing to objects while
the panel has the focus.

### Claude or ChatGPT

The first list below the message, **AI**, chooses who a new chat is with: **Claude** or **ChatGPT**. One
whose program is missing is shown as "not found" and cannot be chosen. If only one is there, new chats
are with that one.

A chat stays with the AI it began with, because the other program does not know what was said. In an
open chat the list is disabled; use **New Chat** to choose again. If the program of a chat is no longer
installed, the chat can still be read.

An icon shows who each chat is with, and its tooltip has the name: an orange starburst for Claude and a
green knot for ChatGPT. It is next to each chat in **Chats** and below **Recent chats**, next to each
message in **History**, and at the top of the open chat. In **History** it is missing if the chat was
deleted.

### Model, effort and permissions

The other lists below the message are for the open chat too. A change counts from the next message;
only **Allow everything** counts at once.

| List        | Choices                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Model       | **Default model**, or a model of the plan. For Claude, until the first message: Fable, Opus, Sonnet and Haiku                              |
| Effort      | **Default effort**, **Minimal**, **Low**, **Medium**, **High**, **Extra high** or **Maximum effort**; those the model has                  |
| Permissions | **Ask before edits** (at first), **Edit without asking**, for files such as scripts, or [**Allow everything**](#permissions-and-questions) |

The default model and effort are those of the user's settings of Claude Code or Codex. The models of
ChatGPT are asked from Codex when ChatGPT is chosen, which needs the user to be signed in; the panel
says so if they are not.

New chats begin with what was chosen last in these lists, also after a restart of Easel: the AI, the model
and effort for that AI, and the permissions, which are the same for both. So after **Allow everything**,
new chats do not ask either, until something else is chosen. A change in an older chat counts for new ones
too, but other chats that exist keep their own choices.

This is remembered for each user and project, as `newChat` in
[`.easel/user.json`](projects.md#settings-in-easel), which is not in version control. Others who work on
the project have their own choices, and a project where nothing was chosen begins with the defaults:

```json
{
  "newChat": {
    "agent": "claude",
    "edits": "all",
    "claude": { "model": "opus", "effort": "medium" },
    "chatgpt": { "model": null, "effort": null }
  }
}
```

The values are those of `options` in the [file of a chat](#where-chats-are-saved). What is missing or not
valid gets its default: `"claude"`, `"ask"` and `null`.

### Permissions and questions

The AI asks above the message before it runs a command, opens a web page or, with **Ask before
edits**, changes a file. The request shows the command or the change.

- **Allow** allows it once.
- **Allow Similar** also allows the like until the program of the chat ends: when the editor
  closes, when another chat gets a message while this one is idle, when **Stop** starts a queued
  message, or after a change of the model, effort, permissions or [what packages add](#what-packages-add).
- **Allow All in This Chat** allows this and everything after it in the chat: commands, web pages and
  changes of files, also outside of the project, which **History** cannot take back. It is saved with the
  chat, so it also counts after a restart of Easel. It is the same as **Allow everything** in the list of
  permissions below the message, where the user can take it back. But other chats and new ones still ask:
  only a choice in the list is [remembered for new chats](#model-effort-and-permissions).
- **Deny** does not. What is written in the field above the buttons tells the AI what to do instead.

With everything allowed, the AI still asks its questions, still cannot edit files of scenes, and what the
settings of Claude Code deny stays denied.

Reading files and the [tools of Easel](#what-the-ai-can-do-in-the-editor) need no permission. When
the AI has a question, it is shown with its choices and a field for another answer. If the panel is
closed or behind another one, a notification says who waits.

With ChatGPT, some of this is different:

- Codex runs commands in its sandbox: with **Ask before edits** they can only read, and with **Edit
  without asking** they can also write in the project. Codex can ask for more when a command needs it.
  Commands that Codex knows to only read files run without a question.
- **Edit without asking** is for files inside the project. Changes outside of it, and in folders named
  `.git`, `.codex`, `.agents` or `.claude`, are asked about anyway.
- Changes of files have no **Allow Similar**; use **Edit without asking** instead.
- One request can be about several files, which are listed with their changes.

The settings of the program count too, with their permission rules, hooks and MCP servers. So send
messages only in projects you trust, as with Play.

- Claude Code: those of the user in `~/.claude/`, and `.claude/` and `CLAUDE.md` in the project.
- Codex: those of the user in `~/.codex/`, and `AGENTS.md` in the project, or `CLAUDE.md` in a folder
  that has no `AGENTS.md`. How it asks for permission and its sandbox are those above, not those of
  its settings.

### Chats

**Chats** lists the chats of the project, the latest first, each with the
[icon of its AI](#claude-or-chatgpt). Click one to read it or go on with it, or
the trash can next to it to delete it. A new chat shows the latest five. Chats can be continued after a
restart of Easel. Several can work at the same time; each does one message at a time.

Closing the window or opening another project stops the AI.

### Usage limit

Before a message of the user is sent, Easel asks Claude Code or Codex what is left of the plan. This
works the same with Claude and ChatGPT, and uses nothing of the plan. The chat is paused if

- less than 10% of the session (the limit for a few hours) is left,
- the week has nothing left, or
- the limit is reached while the AI works.

```
│ Queued  Add a window next to the door                            🗑 │
├─────────────────────────────────────────────────────────────────────┤
│ [What should Claude do?                                           ] │
│ Your Claude session has 7% left. It resets at 20:20.                │
│            [Cancel] [Send Anyway] [Continue as Soon as Possible]    │
└─────────────────────────────────────────────────────────────────────┘
```

- While a chat is paused, these buttons are in the place of **Send**. A message that was not sent yet is
  a **Queued** row above them. `Enter` adds more messages to the queue.
- **Continue as Soon as Possible** waits for the reset. A timer, such as **Continues in 1:12:05**, and
  **Cancel** are shown then. One minute after the reset, the chat goes on by itself, also if another
  chat is open: it sends what is queued. If the limit stopped the AI in the middle of a message, it first
  sends **Continue**, with a note that has the AI go on where it stopped.
- **Send Anyway** uses what is left for the first queued message. It is not there if nothing is left.
- **Cancel** ends the pause. Messages that were not sent go back into the message box. What the AI did
  already stays.
- If the time of the reset is not known, it is tried every 15 minutes. If there is still too little
  after the wait, the chat waits again.
- Easel has to stay open with the project, and the computer awake. What waits is only kept in memory: after
  closing the project, messages that were not sent are gone.
- **Chats** says **waits for usage** for a paused chat. If the panel cannot be seen when a chat is paused, a
  notification tells about it.
- Easel does not ask the program again for 5 minutes if at least 25% was left. If the program is too old to say what is
  left, or the plan has credits that are used after the limit, messages are sent without asking.
- The [task list](#tasks) does not ask. It works until the limit is reached, and then waits by itself.

### Tasks

**Tasks** at the top of the panel is a list of what the user wants to have made. The AI sorts it into
groups, finds out what has to be made first, and does one task after the other without anyone sending
messages.

```
┌ [← Make a door] [Chats] [Tasks] [History] [+ New Chat] ┐
│ [What should be made? Paste a list to add …   ] [+ Add] │
│ ☺[Claude ▾] ⛨[Ask before edits ▾]    [☑ Plan] [▶ Start] │
│ 1 of 3 done                                             │
│ ┌─────────────────────────────────────────────────────┐ │
│ │ ✺ 1. Door and key                    [💬 Open Chat] │ │
│ │ Both change the door script.                        │ │
│ │ ☺[Claude ▾] ✦[Sonnet ▾] ◔[Medium effort ▾]          │ │
│ │ ✓ A key that the player can pick up                 │ │
│ │   ▸ Result                                          │ │
│ │ ○ A door that only opens with the key          [🗑] │ │
│ └─────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────┐ │
│ │ ✺ 2. Level select                                   │ │
│ │ After: Door and key                                 │ │
│ └─────────────────────────────────────────────────────┘ │
│                                          [🗑 Clear Done] │
└─────────────────────────────────────────────────────────┘
```

- **Adding**: write a task and press `Enter` or **Add**; `Shift+Enter` starts a new line. A text in
  which every entry starts with `-`, `*`, `•` or a number such as `1.` becomes one task for each entry,
  with the indented lines below it. Any other text is one task, of at most 10,000 characters. Tasks can
  be added while the AI works.
- **Claude** or **ChatGPT** in the list at the top is who makes the next plan and does the groups in it.
  Groups that are planned already keep theirs. If only one of the programs is installed, it is that one.
- **Plan** has the AI sort the tasks into groups. Tasks that need the same scripts, scenes or pages of
  the docs go together. For each group it says why, which groups come first (**After**), and which
  model and effort it gets: the cheapest that will do. The plan is one short answer with medium effort,
  of Sonnet or of the default model of ChatGPT. It gets the texts of the tasks, the groups that were
  begun and the lists of what is in the project. **Plan** again sorts anew every group that was not
  begun, and forgets the AI and models that were chosen for those.
- Each group shows the [icon of its AI](#claude-or-chatgpt), and has lists for the **AI**, **model** and
  **effort**. A change counts from its next task. The AI cannot be changed anymore once the group has a
  chat. Another AI begins with its default model and effort.
- **Start** works through the groups from top to bottom. It plans first what is not planned.
  - **Each group is one chat**, and each task a message in it, so the AI still knows what it read for
    the task before. **Open Chat** shows it. The [history](#history) has a version before and after
    each task.
  - A group starts when all groups that it comes after are done, and the AI is told their results, also
    those of the other AI.
  - Tasks that were added meanwhile are planned before the next group begins. One that builds directly
    on a group that was begun can go on in the chat of that group, if both are of the same AI.
- **Stop** stops the task that is worked on. **Start** goes on with it in the same chat.
- **Ask before edits** (at first), **Edit without asking** or **Allow everything** is for the chats of all
  tasks of the project, and saved with the list. With the first two, the AI still asks for commands and
  web pages, in the chat of the group, and the list waits for the answer. With **Allow everything**, it
  asks only its own questions. A change also counts for the task that is worked on: **Allow everything**
  answers what it is asking for, and another choice takes that back in the chats of all groups.
- What was allowed in a chat itself, also **Allow All in This Chat**, does not count for the next group. If the
  panel cannot be seen, a notification tells about the question, and also when the list has ended.
- When the **usage limit** of the Claude or ChatGPT plan is reached, the list waits until it resets, and
  then goes on by itself in the same chat. The panel shows when, and which plan it is. If the time is
  not known, it tries again every 15 minutes. Easel has to stay open and the computer awake. Groups of
  the other AI wait too. To do those first, stop the list, and choose the other AI for the groups that
  were not begun.
- A task that the AI could not finish is **Not done**, with the reason below it. The rest of its group
  and the groups after it are not begun; other groups are. After two tasks in a row in which the
  program itself failed, for example because nobody is signed in, the list stops. **Start** tries again
  what is not done.
- **Result** opens the end of what the AI said about a task that is done. The trash can takes a task off
  the list, which undoes nothing. **Clear Done** takes off all that are done. Their chats stay, but
  later plans do not know about them anymore.

The user can write messages in other chats while the list is worked on. It is not possible to go back
in the history then, except while the list waits for the usage limit. If the chat of a group is
deleted, its tasks that are not done start over in a new chat.

### History

Easel keeps a version of the whole project from just before each message and from after the AI was
done with it, so you can go back, and forward again. It does not need Git.

- Below each message are **Before** and **After**, and how many files were changed; point at that for
  their names. **After** is missing while the AI works, if no file was changed, and if Easel was closed
  before the AI was done.
- **History** at the top of the panel is a timeline with the messages of all chats, the latest first,
  with the icon of the AI, the same buttons and the names of the changed files. A filled dot marks what the saved files of
  the project are now.
  If it was changed since the last message, **Now, with changes since the last message** is on top.

```
┌ [← Make a door] [Chats] [Tasks] [History] [+ New Chat] ┐
│ Keep the last [10 messages ▾]  1.8 MB used             │
│                                       [🗑 Clear History] │
│ ● ✺ Make it red                               just now │
│ │ [⟲ Before] [✓ After]                                 │
│ │ ▸ 1 file changed                                     │
│ ○ ✺ Make a door that opens               5 minutes ago │
│   [⟲ Before] [⟲ After]                                 │
│   ▸ 2 files changed                                    │
└────────────────────────────────────────────────────────┘
```

Click a version and then **Go to This Version**. All files become what they were then: scenes,
prefabs, scripts, assets and settings, **including what the user changed**, not only what the AI did.
New files are deleted and deleted ones come back. The editor first saves what is open and leaves
prefab mode, then shows the open scene as it was, without its undo history. If the project is not like
any version, it is kept first, as **Before you went to another version**, so nothing is lost.

The chat itself stays. The AI is told with the next message that the files are different, and the chat
of that message says that you went back.

It is not possible to go back while a chat or the [task list](#tasks) is working, nor while the open
scene has changes and no file yet.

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
- folders outside of `public/` with a file `CACHEDIR.TAG`, such as those that Rust builds in;
- folders whose names start with a dot, such as `.git/` and `.claude/`, but `.easel/project.json`,
  `.easel/packages.json` and `.easel/models/` are in them;
- the files of [linked packages](packages.md), which other projects can use too;
- changes of a new scene that was never saved, as it has no file.

A file that another program uses or protects cannot be changed. The panel then names it, and the rest
of the project does go back.

## What the AI can do in the editor

With every message the AI is told the open scene or prefab with its objects, the selection and, when
it changed, the scenes, scripts, prefabs, assets and packages of the project. Besides the files of the
project, it has these tools of Easel:

| Tools                                                                                                                    | What they do                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_scene`, `get_objects`, `get_project`, `get_component_types`, `read_docs`                                            | Look at the open scene, the project, the components there are, also those of packages, and this documentation                                                                                                                                      |
| `create_objects`, `create_ui`, `update_objects`, `move_objects`, `duplicate_objects`, `delete_objects`, `select_objects` | Change or select objects of the open scene or prefab, with their components and [scene icons](scene-format.md#scene-icons) and [Hierarchy colors](scene-format.md#hierarchy-colors), and whether they are [Static](scene-format.md#static-objects) |
| `place_objects`                                                                                                          | Place objects with the [Transform actions](editor.md#transform-actions), such as at the Scene view's camera or on the ground                                                                                                                       |
| `create_prefab`, `apply_to_prefab`, `open_prefab`, `close_prefab`                                                        | Make and change prefabs                                                                                                                                                                                                                            |
| `create_scene`, `open_scene`, `update_scene_settings`, `save`                                                            | Work with scenes                                                                                                                                                                                                                                   |
| `play`, `read_console`, `stop_play`                                                                                      | Play the open scene, read errors, warnings and logs, and close the Play windows it opened                                                                                                                                                          |
| `add_package`                                                                                                            | Ask the user to [add a package](packages.md#online-packages), such as [Multiplayer](packages.md#multiplayer), without waiting for the answer. The tools and docs of the package are there with the next message                                    |

Changes of the scene go through the editor and show at once. Claude and ChatGPT have the same tools.
Codex reaches them at an address of the computer itself (`127.0.0.1`), which only works with a key that
is new for each start, and for as long as the program of the chat runs.

The tools with which the AI edits files are turned off for `*.scene.json`, because the editor has the
scene open. Scripts, materials, animation graphs, UI and settings it writes as files, and the editor
shows them right away.

### Saving and Undo

What the AI does is saved, and **cannot be undone** with `Ctrl+Z`; go back with the
[history](#history) instead. Sending a message saves the open scene and prefab, which can still be
undone. While the AI works, the editor saves and then clears the undo and redo history:

- after each tool of Easel that changes the scene or a prefab, creates a scene or saves;
- after each change of a file and each command of the AI that succeeded. A command counts even if it
  only reads, such as `git status`.

Looking, selecting, opening and playing do neither. Saving writes the open scene, in
[prefab mode](editor.md#prefab-mode) the open prefab, and [other files](editor.md#saving-files) such as
materials that were changed in the editor, **including unsaved changes of the user**. The
history that is cleared includes the user's own steps, that of the scene and that of the open prefab.

A new scene that has no file yet is not saved, and Easel does not ask where to save it: the history is
kept then, and the AI asks the user to save the scene with **File ▸ Save**. The history is also kept
when saving fails, which a notification tells.

The [history](#history) only has the last messages. To keep a version for good, commit it with
[version control](version-control.md).

Easel also gives the AI instructions: values that someone will want to adjust become
[script attributes](scripts.md) and internal ones stay in code, reusable things become prefabs,
hierarchies are sensible, and UI follows the [structure of `src/ui/`](ui.md). To add rules for a
project, write them in `CLAUDE.md` in its folder, which both read. If there is an `AGENTS.md` too,
ChatGPT reads that one instead.

### What packages add

[Packages](packages.md#telling-the-ai-how-to-use-a-package) can add short instructions and pages for
`read_docs`. Only packages count that the project links and the user allowed to do that, and the AI is told
that the text is from their authors. `read_docs` lists their pages after those of Easel, such as
`inventory/guide`, and also searches in them.

Packages can add [tools](editor-packages.md#tools-for-the-ai) in the same way. Chats show them with the title of
the package, such as **Inventory: Add an item**, and a puzzle piece. They need no permission, like the tools of
Easel. After those that change something, the editor saves and clears the undo history. Stopping the AI
does not stop the tool of a package that is running.

When any of that changes, such as when a package is imported, the next message in a chat starts its program
again with it, and goes on with the same conversation. Codex keeps the instructions that a
conversation began with, so ChatGPT gets the new ones with that message.

What packages add is a part of every chat, so it is limited: 2,000 characters of instructions and 4,000 for the
tools of a package, and 8,000 and 12,000 for all packages of a project.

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
  "options": { "agent": "claude", "model": null, "effort": null, "edits": "ask" },
  "items": [{ "id": "…", "kind": "user", "text": "Make a door that opens" }]
}
```

- `agent` is who the chat is with, `"claude"` or `"chatgpt"`. Chats from before there was a choice do not
  have it, and are with Claude.
- `model` and `effort` are `null` for the defaults. `effort` is `"minimal"`, `"low"`, `"medium"`,
  `"high"`, `"xhigh"` or `"max"`, and `edits` is `"ask"` or `"accept"`.
- `items` is what the panel shows: `kind` is `"user"`, `"assistant"`, `"thinking"`, `"notice"` or
  `"tool"`. Results of tools are cut off after 8,000 characters.
- `sessionId` is the conversation of the program, which keeps what the AI remembers: Claude Code in
  `~/.claude/`, and Codex in `~/.codex/`. If it is gone there, for example because the project was moved
  to another folder or computer, the chat goes on, but the AI does not remember what was said before.
  The panel says so.
- `"wentBack": true` is there after going to another version, until the AI was told.
- Deleting a chat deletes this file, but not the conversation in `~/.claude/` or `~/.codex/`, nor the
  versions of the project from its messages.

The [task list](#tasks) is in `.easel/tasks/tasks.json`, in a folder with the same `.gitignore`. Easel
reads it when the project is opened and writes over it, so do not edit it while the project is open:

```json
{
  "version": 1,
  "tasks": [
    {
      "id": "7d9c…",
      "text": "A door that only opens with the key",
      "state": "waiting",
      "isBegun": false,
      "result": ""
    }
  ],
  "groups": [
    {
      "id": "a41e…",
      "title": "Door and key",
      "reason": "Both change the door script.",
      "tasks": ["7d9c…"],
      "after": [],
      "agent": "claude",
      "model": "sonnet",
      "effort": "medium",
      "chat": null
    }
  ],
  "agent": "claude",
  "edits": "ask"
}
```

- `agent` is `"claude"` or `"chatgpt"`: who does a group, and at the end, who makes the next plan. It is
  `"claude"` if it is missing, as in lists from before there was a choice.
- `edits` is `"ask"`, `"accept"` (edit without asking) or `"all"` (allow everything).
- `state` is `"waiting"`, `"running"`, `"done"` or `"failed"`. `isBegun` says that the AI got the task,
  so that it goes on with it instead of starting. `result` is the end of what the AI said, or why it is
  not done, with at most 1,200 characters.
- A task that is in no group is not planned yet. The groups and their `tasks` are in the order in which
  they are done, `after` has the ids of groups that come first, and `chat` is the id of the chat, or
  `null` before it began.
- The list does not start by itself when the project is opened.

The versions of the [history](#history) are in `.easel/snapshots/`, also with a `.gitignore` that
contains `*`. Do not edit it; it can be deleted while the project is closed, which clears the history.

- `history.json` has the `limit` and the `entries`, the oldest first, each with its `message`, the
  `before` and `after` version and the `changed` files.
- `contents/` has the contents of files and the lists of files that versions are made of, named by the
  SHA-256 of what is in them, with `.gz` if compressed. The same contents are there only once.
- `stamps.json` has the times of files, so that only changed files are read.

## What it cannot do yet

- There is no other AI to choose than Claude and ChatGPT, and an API key cannot be used.
- A chat cannot go on with the other AI, and neither sees the chats of the other. What one made in the
  project, the other finds there.
- Messages are text only: no images or files can be attached. Name a file by its path instead.
- The AI cannot see the Scene view or the game, press keys in it, or bake lightmaps.
- The AI cannot import models, or move, rename and delete assets so that scenes keep using them. That
  is done in the [Project panel](editor.md#project-panel).
- Tasks of the [task list](#tasks) cannot be edited, or moved by hand to another group or place: remove
  one and add it again. Groups are done one at a time. The list does not show how much usage it took, and
  the AI cannot add tasks to it.
- Chats cannot be renamed or searched. Going back in the history changes the files, but not what was
  said: the AI still remembers the messages after it.
- The history cannot take back a single file or compare versions. [Version
  control](version-control.md) compares with commits.
- The AI cannot go back in the history itself; that is up to the user.
