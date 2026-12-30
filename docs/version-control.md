# Version control

The **Version Control** panel keeps the versions of a project: it shows which files changed, commits
them, discards changes, switches and merges branches, pushes to and pulls from a server, and shows
the history. Scenes and prefabs are compared and merged
by object, component and field instead of as lines of JSON.

It works on an ordinary [Git](https://git-scm.com) repository in the folder of the project, so the
command line, GitHub Desktop and other Git programs can be used on it too. Git has to be installed;
without it the panel says so. Easel uses the Git settings, name and hooks of the user.

## Opening the panel

**View ▸ Version Control** (`Ctrl+Shift+G`, `Cmd+Shift+G` on macOS) opens it as a tab beside the
Scene, or brings it to the front. **Add Tab ▸ Version Control** on the right-click menu of a tab opens
the closed panel [on that bar](editor.md#arranging-the-panels). It is closed at first. Its place is saved as
`versionControl` in `easel.layout`.

```
┌ Scene ─ Version Control ─────────────────────────────────────────────┐
│ [main ▾] [New Branch…] [Merge…] [Uncommit Last…] [Pull] [Push]   [⟳] │
├─ Changes (2) ── History ───┬─────────────────────────────────────────┤
│ ☑ All files [Discard Ch…]  │ public/scenes/Main.scene.json           │
│ ☑ Main.scene.json changed ←│ Tower / Door  Changed                   │
│ ☐ notes.txt       new     ←│ Transform › Position  0, 0, 0 → 4, 0, 0 │
│                            │ Tower / Lamp  Added                     │
│ [What did you change?    ] │ ▸ Show as text                          │
│ [✦ Generate] [Claude ▾]    │                                         │
│ [      Commit 1 File     ] │                                         │
└────────────────────────────┴─────────────────────────────────────────┘
```

In a narrow panel, the details of a file are below the list. Drag the bar between the two to resize
them. Easel remembers the share of the list rather than its pixels, so both grow with the panel: one
share for beside each other and one for below each other, for all projects, in local storage under
`easel.versions.split`. **Reset Layout** does not change them.

While the panel can be seen, it looks
for changes when it is opened, when Easel gets the focus back, when files of the project change and
after everything done in it. The round arrow at the top does it by hand.

`Delete`, `F2`, Cut, Paste and Duplicate do nothing while the panel was clicked last, so they never
reach the selected objects by accident. Copy copies selected text. Undo and Redo are still those of
the scene; nothing done in this panel can be undone with them.

## Starting

A project that is not in a repository gets the button **Start Version Control**. It runs `git init` in
the folder of the project. The branch is called `main`, unless the user set `init.defaultBranch` in Git.
If the project has no `.gitignore`, this one is written:

```
node_modules/
dist/
```

Nothing is committed yet. If the project is a folder inside a larger repository, the panel uses that
repository but only shows and commits files of the project. The history then has only commits that
changed the project. Branches are still those of the whole repository. If the larger repository
ignores the project, the project counts as not being in a repository.

[Projects](projects.md#settings-in-easel) lists which files of `.easel/` belong in version control.

## Changes and commits

**Changes** lists the files that differ from the last commit, as **new** (never committed),
**added**, **changed**, **deleted** or, during a merge, **conflict**. Files that `.gitignore` names
are left out. A renamed or moved file is a deleted and a new one.

1. Uncheck the files that should not be in the commit. New changes are checked at first.
2. Describe the changes in the text field, or [generate a draft](#generating-a-commit-message).
   The first line is the title of the commit.
3. Click **Commit … Files**, or press `Ctrl+Enter` in the text field.

Only the checked files are committed, also if another program staged others. If the open scene, the
prefab open in prefab mode or [another file](editor.md#saving-files), such as a material, has unsaved
changes, the button starts with **Save and**: it saves all of them first and commits those files along
with the checked ones, unless they were listed and unchecked. If the
scene has unsaved changes while a prefab is open, leave prefab mode first.

If Git does not know who the user is, the panel has fields for **Name** and **Email**. Both are saved
in the settings of this repository (`user.name` and `user.email` in `.git/config`) with the first
commit or merge.

### Generating a commit message

With at least one file checked, choose **Claude** or **ChatGPT** below the empty message box and
click **Generate**. The list starts with the AI selected in [AI Code](claude-code.md), or the only
one installed. A choice here lasts for this window and leaves AI Code alone. Both panels use the
same installed programs and sign-ins. Generating uses the chosen AI's plan.

Review the suggested title, for example `Add oak textures to the forest`, and edit it before
clicking **Commit**. Clear the field to generate again. If you type while waiting or change which
files are checked, Easel leaves the field alone. During a merge Git supplies the message instead.

Only **Generate** asks the AI. It sends a summary of the checked files on disk, capped at 4,000
characters. Easel counts files by change and type, with up to three names from each of the three
largest folders per group. For example, 300 added PNGs in `public/Forest/` count as 300 images.
Images, models, JSON (including scenes and prefabs), `.meta` files and lockfiles contribute no
file contents. Easel can include excerpts from up to eight small source or text files (at most
128 KiB each), preferring code over notes. Unsaved edits are left out. Uncheck sensitive files first.

The AI sees neither the chat history nor the editor's tools. Claude uses Haiku and ChatGPT uses the
default Codex model at low effort. Easel waits up to 30 seconds and reuses the last suggestion for
the same summary and AI while the project stays open. It creates no chat, commit or project file.

### Uncommitting the last commit

To fix a message or leave files out of a local commit, click **Uncommit Last…** in the top bar.
Check the branch and the first seven characters of the commit hash, then click **Uncommit**.
**Cancel** keeps the commit. This works from **Changes** and **History**.

The whole repository must be clean, including staged, unchecked and new files outside the project.
Ignored files do not count. Save unsaved editor changes and commit or discard pending changes first.
Easel checks again when you confirm. It refuses to uncommit if the branch or last commit changed,
if a merge or another Git operation is in progress, or if no branch is open. The commit must
change files only inside the project. Merge commits, empty commits and commits already on a
remote branch known to Git are excluded. Easel does not contact the server to check.

The branch moves back one commit. For a first commit the branch has no commits again. The files on
disk and the Git index stay as they were, so the changes are staged. **Changes** opens with every
file checked. The message box gets the previous title and body unless you already wrote a draft.
Edit the message, uncheck any files to leave out and click **Commit … Files**. For example, after
uncommitting a change to `Level.scene.json` and `notes.txt`, uncheck `notes.txt` and commit the scene
as `Move the tower door`. The notes stay staged and listed in **Changes** for a later commit.

## Discarding changes

Discarding brings a file back to how it was in the last commit. It cannot be undone, not with Undo
and not with Git, so the panel always asks first. **Cancel** has the focus in the question.

- The arrow at the right of a file in **Changes** (**Discard changes to …**) discards that file.
- **Discard Checked…**, beside **All files**, discards all checked files. New changes are checked at
  first, so uncheck what should be kept.

A **changed** or **deleted** file comes back as it was, also if another program staged it. A **new**
or **added** file is deleted from disk; folders that become empty stay. A moved file is a deleted and
a new one, so discard both to move it back. Like switching branches, discarding refuses to start in
prefab mode or while the open scene or another file has unsaved changes, and Easel reads the project
again afterwards.
Files cannot be discarded during a merge; use **Abort Merge…** there.

## Comparing

Click a file to see what changed in it. For a `*.scene.json` or `*.prefab.json` file that is a list of
objects:

- **Scene** has changed [scene settings](scene-format.md#scene-settings) and the order of the objects
  at the top.
- Each object has its name after those of the objects it is in, such as `Tower / Door`, and is
  **Added**, **Removed** or **Changed**. Objects inside an added or removed object are only counted.
- A changed object has a row for each field, as `Transform › Position  0, 0, 0 → 4, 0, 0`. Names of
  components and fields are those of the Inspector as far as the file has them, objects are shown by
  name instead of by id, `Order of Objects` means its children changed places, and a component that
  one version does not have is **Added** or **Removed**.

Objects are matched by `id`, so an object keeps its history when it is renamed or moved to another
parent. An object that was deleted and made again, also when a file is written by hand with new ids, is
a removed and an added one. Fields left out of the file count as their default. A script attribute that
one version does not have shows as **Default** there. **Show as text** shows the changed lines of the
JSON.

Other text files, also materials and animation graphs, are compared line by line, up to 2000 lines.
Files that are not text, or larger than 16 MB, are only listed.

## Branches

The list at the top shows the open branch, and switches to the one that is chosen. **From a server**
lists the branches that Git fetched before and that are not on this computer yet; choosing one, such as
`origin/caves`, makes the branch `caves` that follows it. **New Branch…** makes a branch from the open
commit and switches to it.

Changes that were not committed come along to the other branch. If switching would overwrite one of
them, nothing happens and the panel says which files to commit first.

Switching and merging replace files of the project, so they refuse to start in prefab mode, or while
the open scene or [another file](editor.md#saving-files) has unsaved changes. Afterwards Easel reads the whole project again and shows the open
scene as it is in the new version, without its undo history. If the new version does not have that
scene, its objects stay open as an unsaved scene.

## Merging

**Merge…** brings the changes of another branch into the open one. All changed files have to be
committed first; new files can stay. If the open branch has no commits of its own since the two
parted, it just moves on to the last commit of the other branch. Otherwise a commit is made that joins
both.

Git merges other text files line by line. Easel merges scenes and prefabs by object, starting from the
last version that both branches have in common:

- Changes to different objects, different components of an object and different fields of a component
  are all kept. Added objects are kept, and an object that one branch removed is removed if the other
  did not change it.
- **Tags**, and the overrides of prefab instances, are merged one by one.
- Values an instance only copies from its prefab are not worth a question. If one branch overrides
  such a value, that one is taken.
- The attribute types in `scripts` and the `name` of the scene are those of the open branch. The
  editor writes them again with the next save.
- An object whose parent is gone is put where it was in another version, or at the top, and so is one
  that would end up inside itself. The panel tells which ones.

If nothing is left to decide, the merge is committed at once.

### Conflicts

A file that both branches changed in a way that does not fit together gets the status **conflict**, and
the panel shows **Merging swamp into main** with the number of files to settle. Until then, a scene or
prefab with a conflict stays on disk as it is in the open branch, so the project still opens; other
text files have Git's marks (`<<<<<<<`, `=======`, `>>>>>>>`).

- For a scene or prefab, there is a question for each field that both changed to something else, such as
  `Door › Transform › Position`, with the value of each branch and the one **Before**. It is about the
  whole object or component if one branch removed what the other changed: **Remove it** or **Keep it,
  with its changes**. **Choose All of main** and **Choose All of swamp** answer all of them. **Resolve**
  writes the merged file. It replaces what was saved to that file since the merge began; the panel
  warns if there is anything.
- For other files, **Use the File of main** or **Use the File of swamp** takes one version as a whole,
  and **Delete It, like swamp** accepts that a branch deleted it. Text can be edited by hand as well:
  **Open in Code Editor**, remove the marks, save, and click **Mark as Resolved**.
- A scene or prefab is settled as a whole file if a branch deleted it, if the branches added it
  separately, or if one of the versions is not a valid file.

**Finish Merge** then commits everything that the merge changed, with the message in the text field.
Changes made to tracked files meanwhile are included; new files are not. **Abort Merge…** asks, and
goes back to how everything was before the merge. A merge that was started with another program can be
settled and finished here as well.

## Push and pull

**Push** sends the commits of the open branch to a server, such as GitHub. **Pull** gets what the
server has and merges it into the open branch. Both are beside **Merge…**, and neither can be used
before the first commit or without an open branch.

The server has to be set up with another Git program; the panel cannot add one or clone a project:

```
git remote add origin https://github.com/name/game.git
```

A branch that follows one of a server, such as a cloned one, uses that one. Another branch uses
`origin`, or the only server there is, and its first push makes it follow the branch of the same name
there. `branch.<name>.pushRemote` and `remote.pushDefault` of Git are followed.

The number on a button, as in **Push (2)**, counts the commits that only this computer or only the
server has, as of the last time Git heard from it. **Pull** hears from it anew, which also updates
**From a server** in the list of branches. A push is never forced.

**Pull** works like [Merge](#merging), so scenes and prefabs are merged by object, not by line as
`git pull` does it. If only the server has new commits, the branch just moves on to them, and changes
that are not committed come along unless they are in the way. If both have new commits, commit your
changes first. Conflicts are settled as [those of a merge](#conflicts), then **Finish Merge**; push
afterwards. Like switching branches, pulling refuses to start in prefab mode or while the open scene
or another file has unsaved changes. Pushing only sends what is committed.

Easel uses the sign-ins that Git remembers and never asks for a password or passphrase. If the server
needs one, run `git push` in a terminal once. The panel says at its bottom why a push or pull did not
work, starting with **Push failed.** or **Pull failed.**, for example:

| Message about                        | What to do                                        |
| ------------------------------------ | ------------------------------------------------- |
| no server yet                        | Add one with `git remote add origin <address>`    |
| commits that are not on the computer | **Pull**, then **Push** again                     |
| not being let in                     | Sign in with Git in a terminal; check your access |
| not reaching the server              | Check the internet connection and `git remote -v` |
| the server refusing it               | Read the reason below, such as a protected branch |
| committing changes first             | Commit, or [discard](#discarding-changes) them    |

## History

**History** lists the commits of the open branch, the latest first, 50 at a time with **Show More**.
Each has its title, author, time and the first 7 characters of its hash. Click one to open
it: below the title are the rest of its message, the number of files and a box with the files, each with
the icon of its type, its folder and `changed`, `added` or `deleted`. Click a file to compare it with the
version before. For a merge, that is the branch it was merged into.

## Files

| File         | What it is                                     |
| ------------ | ---------------------------------------------- |
| `.git/`      | The repository. Never change it by hand        |
| `.gitignore` | What to leave out of it; new projects have one |

An agent that works in the files of a project can use Git on the command line. To merge a scene by
object it needs the panel, or has to do it itself: match objects by `id`, keep parents before their
children, and keep the file [valid](scene-format.md#rules-the-editor-checks). Plain Git merges
JSON by line, which can break a scene without reporting a conflict.

## What it cannot do yet

- Clone, add or change a server, or fetch without pulling. Use another Git program for that.
- Force a push, pull with a rebase, or push tags.
- Go back to an arbitrary commit, restore a file from the history, or discard only a part of the
  changes of a file. Use `git restore` or `git switch` for that; Easel notices the change.
- Stash, tag, rebase, cherry-pick, revert, amend, or rename and delete branches. While a rebase,
  cherry-pick or revert of another program is unfinished, the panel only shows files.
- Commit a part of a file, or a part of the objects of a scene.
- Compare two branches, or any two commits, with each other.
- Compare or merge materials, animation graphs and other JSON by field.
- Show both versions of a scene in the Scene view, or preview the result of a merge there.
