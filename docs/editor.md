# The editor

Easel is an Electron app for Windows, macOS and Linux, with a dark interface laid out like Unity. The
look is near-black blue-grey panels with rounded controls; the active tab has a blue underline, and
selected rows, active tools and the **Add Component** button are bright blue. Scrollbars are thin,
rounded and grey, without arrows, and get lighter under the mouse.
It opens on a list of projects; opening one shows the editor window.
Every window, including the windows that play a game, has the Easel icon: a white easel on a blue
rounded square.

## The list of projects

A side bar on the left has the Easel logo, a white easel on a blue rounded square, and three buttons:
**Projects** with the number of projects, [**What's New**](#whats-new-and-updates), and **Settings…**. The
page of the button that is blue fills the rest of the window, and the window always opens on **Projects**.

The header of that page has the title **Projects**, the field **Search projects**, and the buttons **Open
Project…** and the blue **New Project**. Below is a table of the projects opened before, the last one at the
top, with these columns, which cannot be sorted another way:

- **Name**: a picture, the name and the folder.
- **Last opened**, such as **3 hours ago**. A project whose folder is gone is marked **Folder not found**
  there, with a warning sign instead of the picture.
- **Version**: the [version of Easel](projects.md#settings-in-easel) that it was last used with, such as
  **Easel 0.1.0**. A version that is newer than the Easel that is running is red, and Easel asks before it
  opens that project. Once it is open, its version is that of the running Easel. A project that was not
  opened since Easel notes its version shows none.

The picture shows the scene as the Scene view showed it, without the grid, gizmos and icons. Easel makes it
when a project has opened and after each save of the scene, but not in prefab mode, and keeps it in
`.easel/picture/scene.jpg` (240 × 150, not in version control). It cannot be chosen. A project without one,
such as one that was not opened since Easel makes them, has the
[app icon](game-settings.md#app-icon) of the game there, or else the first letter of its name, in one of
seven colors picked from the folder's path.

```
┌ Easel ────────┬──────────────────────────────────────────────────────────────
│ Projects    2 │ Projects      [Search projects] [Open Project…] [+ New Project]
│ What's New  1 │ Name                          Last opened     Version
│ Settings…     │ ▦ Rocket                      3 hours ago     Easel 0.1.0  ⋮
│               │   F:\Games\rocket
│ Easel 0.2.0   │ ⚠ Old Game                    Folder not found             ⋮
│ You have 0.1.0│   F:\Games\old
│ [ Download ]  │
```

With no projects, the middle of the page says **No projects yet**.

- **Search projects** shows only the projects with the text in their name, in any case. `Escape` clears it.
- **New Project** opens a screen with a template, the name, the location and packages, and makes the project in a
  new folder with its name ([details](projects.md#a-new-project)).
- **Open Project…** opens the folder of an existing Vite + PlayCanvas app.
- **Settings…**, in the side bar, opens the [Settings window](#settings) with only the
  preferences for all projects, since no project is open.
- Clicking a project opens it with the scene it was left with, or else the `startScene` of
  `.easel/project.json`. The button with three dots at the right of its row, or a right-click on the row,
  opens a menu with **Show in Explorer** (**Show in Finder** or **Show folder** elsewhere), **Move
  project…**, **Remove from list**, which does not touch its files, and **Delete project…**. For a project
  whose folder is gone, it has only **Find folder…** and **Remove from list**.
- **Move project…** asks for the folder to move the project into, shows the old and the new path, and moves
  it with **Move Project**. See [moving a project](#moving-a-project).
- **Find folder…** is for a project that was moved or renamed without Easel: choose the folder where it is
  now, and it keeps its place in the list and the scene it was left with. Easel asks if the project there
  has another name, and refuses a folder that is in the list already.
- **Delete project…** asks first: type the name of the project as the
  list shows it, with the same capitals, and click **Delete Project** or press `Enter`. That moves
  the whole folder of the project, also files that Easel did not make, to the Recycle Bin or Trash,
  and takes the project off the list. To get it back, restore the folder from there and use
  **Open Project…**. If the folder cannot be moved, for example because a program uses its files,
  Easel says so and the project stays on the list.
- If another Easel on the computer has a project open, its menu says **Open in another Easel window**, and
  **Move project…** and **Delete project…** are gray until it is closed there.

### Moving a project

A project can only be moved from the list of projects, so not while it is open. The folder keeps its name:
`F:\Games\rocket` moved into `D:\Work` becomes `D:\Work\rocket`. It cannot be renamed there, go into itself,
or replace something with that name.

- On the same drive, the move is done at once. To another drive, Easel copies all files, checks that none is
  missing or changed, and only then moves the old folder to the Recycle Bin or Trash. That can take minutes,
  and Easel cannot be closed until it is done. If the old folder cannot be moved there, Easel says so, and
  it has to be deleted by hand.
- If something goes wrong before that, the project is still at its old place. On Windows, a program that
  uses a file of the project, such as a code editor or a terminal, prevents the move. So can Easel itself if
  it played or built a project with its own `node_modules/vite`, until Easel is restarted.
- All that is in the folder comes along, such as Git, builds, chats, tasks, the AI history and unsaved
  changes. Linked packages, also those of **Use My Folder…**, go on working.
- Not kept are what Claude remembers of [earlier chats](claude-code.md#where-chats-are-saved), which can
  still be read, and what games saved in the browser storage of Play on this computer, as both belong to
  the path of the folder.
- Paths to files outside of the project that are relative, such as `"file:../library"` in `package.json`,
  are not changed. If a tool in `node_modules/` does not work after a move, run `npm install` again.

**File ▸ All Projects…** in the editor goes back to this list. This window has no menu bar on Windows
and Linux: the [menus](#menus) are only in the editor window.

### What's new and updates

**What's New** in the side bar lists the released versions of Easel, the newest
first, each with its date and its features and fixes. Those are numbered, and end with a link to
their commit on GitHub. Click a version to open or close it. The version that is running is marked
**Installed**. The header says whether Easel is up to date.

- When there is a newer version, a blue bubble on **What's New** has the number of newer versions, and
  these are marked **New**. The bottom of the side bar has the newest one, on every page, and **Download**
  there opens the page with the installers in the browser. Easel
  does not install an update itself: close it and run the new installer.
- For Windows, that page also has `Easel-<version>-windows-portable.zip`, which needs no installation:
  extract all of it to a folder and start `Easel.exe` there. To update, extract the new one to a new
  folder and delete the old folder. Settings and the list of projects are in `%APPDATA%\easel-editor` of the
  user, not in that folder, so they stay, and an installed Easel uses the same ones.
- Easel looks for new versions when this window opens, when the window gets the focus an hour or more
  after that, and with **Check for Updates** on that page. It reads the list of releases of
  `https://github.com/IgnasRazanskas/easel-editor` over the internet, so an installed Easel needs no
  Git, account or copy of the source for it. Only while that repository is private, Easel reads its
  tags with the Git of the user instead, which must be installed and signed in to an account with
  access. If it cannot look, it says why in red, and shows the versions it found before, which it
  keeps in `releases.json` next to [`preferences.json`](projects.md#code-editor).

The editor window does not show the version of Easel or whether there is an update.

## The editor window

By default the window opens on the same monitor and at the same size as when it closed. It also
remembers whether it was maximized or in full screen. Easel saves this for all projects under `editor` in
`windows.json` next to [`preferences.json`](projects.md#code-editor), and not in the project. If its title
bar would not be on any screen, for example because the second monitor is off now, the window opens in the
middle of a screen that is there, and it gets smaller if it does not fit. A minimized window is remembered
as it was before.

`Ctrl+R` (`Cmd+R` on macOS), or **View ▸ Reload**, reloads the editor, leaves maximized or full screen
mode and centers the window at 1440 × 900 or what fits. It uses the monitor chosen in
[Settings ▸ Display](#settings) or the primary monitor with **Automatic**. [Play windows](#play)
remember their place too. The list of projects and the Settings window have no saved position.

While a project opens, a white easel covers the window, and a brush paints its canvas over and over. The
text below it is **Reading the project…**, then **Loading the scene…** until the meshes, splats and images of the scene
are there, which it waits for at most 10 seconds. Clicks, shortcuts and most menu commands do nothing
until then; **File ▸ All Projects…**, **Open Project…** and **New Project…** still work.

The same easel shows wherever else one waits for longer: in the Game tab and in Play windows until the game
starts, over the choices of **Build Game** while it builds, over the Package Manager while it imports, updates
or looks for packages, and in [Version Control](version-control.md) while it reads the history, pushes or
pulls. It belongs to Easel: finished games do not have it, and show their own
[loading screen](game-settings.md#loading). It cannot be changed or turned off.

```
┌──────────────────────────────────────────────────────────────────────┐
│ File  Edit  GameObject  View                                         │
│                         [▶|▾] [▣|❚❚|▶❙]                              │
├───────────────┬──────────────────────────────────────┬───────────────┤
│ Hierarchy  [+]│ Scene                                │ Inspector     │
│  Camera       │ [✥|⟳|⤢] [Global ▾] [Snap|▾]           │               │
│               │ [▦|●|◐|◉|▾] [Grid] [Gizmos|▾]        │               │
│  Ground       │        3D view of the scene          │  Name         │
│  Cube         │                                      │  Transform    │
│               │                                      │  Mesh Renderer│
├───────────────┴──────────────────────────────────────┤  Rotate       │
│ Project   [zoom ─●─] [Search]                         │ [Add Component]│
│  ▾ Assets        │  scenes  scripts  Enemy.prefab    │               │
│    ▸ scenes      │                                   │               │
│    ▸ scripts     │                                   │               │
│  Built-in        │                                   │               │
├──────────────────┴───────────────────────────────────┴───────────────┤
│ ✕ Expected ';'  src/scripts/fly.mjs:12:8                    ✕ 1  ⚠ 2 │
└──────────────────────────────────────────────────────────────────────┘
```

The line at the very bottom shows [errors and warnings](#status-line-and-console).

The toolbar has, in the middle, **Play** (`Ctrl+P`), the [instance count](#play), the
buttons of [Play in Editor](#play-in-editor) (`Ctrl+Shift+P`), and the phone and QR code buttons to [test on a phone](#test-on-a-phone).

The settings of the game and **Build Game…** are not in the toolbar but in the [**File** menu](#menus).
Use [**File ▸ Game Settings…**](game-settings.md) for startup and render layers and
[**File ▸ Scene Settings…**](scene-format.md#scene-settings) for gravity, lighting, fog, the skybox
and [baking lightmaps](scene-format.md#baking-static-lighting). **File ▸ Build Game…**
(`Ctrl+Shift+B`) [makes a finished web build](#build-game) of the game.

Dragging a Hierarchy row, a Project file or folder, or any other row in the editor draws no faded
copy of it under the pointer. Only the pointer moves; where it would drop is highlighted, or
previewed in the Scene view.

An open menu, dropdown or picker closes as soon as any mouse button (left, right or wheel) is pressed
outside of it, and on `Esc`.

### Windows over the editor

The windows that open over the editor, such as **Game Settings**, **Scene Settings**, **Build Game**,
**Package Manager** and **Sprite Editor**, have their name at the top and an **X** in the top right
corner that closes them, as `Esc` does. Tabs, where a window has them, are in a side bar on the left, each with an icon. In a
window that asks something, the **X** is the same as the answer that changes nothing, such as **Cancel**
or **Keep editing**. [Finding actions](#finding-actions) has no **X**: press `Esc` or click outside.

### Arranging the panels

The four default panels are **Hierarchy**, **Scene**, **Inspector** and **Project**. At first
the Hierarchy is on the left, the Scene in the middle, the Project panel along the bottom of
those two, and the Inspector on the right at full height. Drag the borders to resize them.

When the editor window changes size, for example when it is maximized, the panels along its sides
keep their size in pixels and the areas in the middle share the rest in proportion:

- A panel keeps its width if it is at the left or right edge of the window, and its height if it is
  at the top or bottom edge. In the default arrangement these are the widths of the Hierarchy and the
  Inspector and the height of the Project panel.
- Areas that reach neither edge grow and shrink in proportion to each other. With the Scene and the
  Game next to each other between the Hierarchy and the Inspector, each half as wide, the two stay
  equally wide at every window size. Areas above each other work the same way.
- The area with the Scene shares that space even when it is at an edge of the window.
- If neither of two areas is in the middle or has the Scene, both share, such as two panels next to
  each other below everything else.

Which areas are in the middle follows from where they are, so moving, opening or closing a panel can
change it. There is no setting for it. Dragging a border sets the new sizes or proportion. A panel
dropped at the very edge of the window takes its space from the Scene.

Right-click a tab or the empty part of its bar and choose **Add Tab** ▸ **Hierarchy**, **Scene**,
**Inspector**, **Project**, [**Animation Graph**](#animation-graph-panel),
[**Version Control**](version-control.md), [**AI Code**](claude-code.md),
[**Console**](#status-line-and-console), [**Game**](#play-in-editor) or a
[panel of a package](editor-packages.md#panels). The panel opens at
the end of that bar and becomes active. Each panel has one tab, so panels that are already open,
on this bar or any other, are greyed out; drag a tab to move an open panel. Near the window's right edge, the submenu opens to the left.

Right-click a tab and choose **Close Tab** to close that specific panel, even if another tab is
active. Closing the active tab selects the tab to its right, or the one to its left if it was
last on the bar. Empty areas disappear. The last tab in the window cannot be closed. Commands
that need a closed panel, such as `F2` to rename a selected object in the Hierarchy, reopen it
on the Scene bar or the first remaining bar if Scene is closed. AI Code opens on the Inspector
bar instead, if there is one, and the Console and the consoles of packages on the Project bar.

Drag a panel by its tab to move it. The highlight shows where it goes.

- Drop in the **middle** of another panel or among its tabs to share that area. Drag a tab
  sideways to reorder the tabs.
- Drop near a **side** of another panel to place the two next to each other.
- Drop at the very **edge** of the window to take up that whole side.

`Esc` during the drag cancels it. Holding a panel over the tab of a hidden one shows that one, to
drop into it. `Shift`+`Space` with the mouse over a panel fills the window with it; pressing it
again or `Esc` brings the others back. `Shift` has to be down before `Space`; `Space` alone never does this.
`Esc` does this before it deselects or closes the Animation Graph. An open menu, popup or dialog, a
drag, a text field, a chat that is working in AI Code, and its Chats, Tasks and History take `Esc`
first.

Easel remembers the arrangement, including closed panels and active tabs, across all projects
in local storage under `easel.layout`. No project files change. **View ▸ Reset Layout** restores
the four default panels in their original positions and closes the Animation Graph, Version
Control, AI Code, Console and Game tabs. Closing the Game tab, also in this way, stops the game in it.

A panel of a package opens by itself the first time. After that it is where the user left it, also
if that is closed, in every project that links the package. `easel.layout.packages` in local storage
lists the panels that were there before.

## Status line and Console

The line along the bottom of the window shows the most important error or warning, where it is, and
how many errors and warnings there are. Errors come before warnings, and what a game printed last
before what is wrong in the project. Without any it says **No problems**, or **Checking the code…**
while the code is checked. Click it to open the **Console** panel at that message. **View ▸ Console**
(`Ctrl+Shift+C`) opens the panel too.

The Console lists one row for each problem and message, with its origin at the end:

- **Project**: files that cannot be used, such as two scripts with the same name or a material that
  is not valid.
- **Code**: errors and likely mistakes in the code
  ([what is checked](projects.md#checking-the-code)).
- **Scene**: in the open scene, [required attributes](scripts.md#required-attributes) of scripts and
  `required` fields of [components of packages](packages.md#component-types) that are not set
  (`Required value is not set: Player ▸ Turret ▸ Bullet`), scripts the project does not have, and
  components whose package is missing or that have a value of the wrong kind.
- **Prefab**: the same in the prefab that is open in [prefab mode](#prefab-mode).
- **Package**: errors in packages that [extend the editor](editor-packages.md#errors), with the title
  of the package, or the place in a script that they name. They go away when its code changes, or when
  it is removed or turned off. Also what is wrong now in a [console of a package](editor-packages.md#consoles),
  such as an error in a rule of a multiplayer game.
- **Game 1**, **Game 2**: what the games in Play windows and in [Play in Editor](#play-in-editor) print,
  with the time. The number is that of the player. A message repeated in a row by the same calls is one row with a count. The last 1000
  rows are kept.

A place in a file is shown as `path:line`, such as `src/scripts/fly.mjs:3`, without the column. A
line of code has one row: **Code** shows the first error of the line, or its first warning if it has
no error, and the next one appears once that is fixed. The errors that one game reports for one line,
reached by the same calls, are one row with a count and the newest text, and so are its warnings.
Logs are not joined that way. So a function that is called from two places has a row for each.

How to use it:

- Click a row to select it. Its whole text, such as the stack of an error, shows below the list,
  where it can be selected and copied. The arrow keys, `Home` and `End` move the selection.
- Below the text of what a game printed is its **stack**: the calls in the project that led to it,
  the innermost first, each with its function and `path:line`. Click a place to open that line in the
  [code editor](projects.md#code-editor). The places in the text of an error are links too, and only
  calls that are not in the text are listed below it.

  ```text
  took damage 10
  Health.damage  src/scripts/health.ts:24
  Bullet.update  src/scripts/bullet.ts:18
  ```

  The lines are those of the files, also for TypeScript. A stack has up to 20 places and leaves out
  the engine, packages and, if there are other calls, `src/easel/`. It starts at the callback of a
  `setTimeout`, not at the code that set it.

- **Double-click** a row, or press `Enter`, to go to the problem: a file opens in the
  [code editor](projects.md#code-editor) at the line, and an object of the scene is selected and
  framed in the Scene view. An object of the scene cannot be reached in prefab mode; leave it first.
  Rows without a known place do nothing.
- The buttons on the right show or hide errors, warnings and logs, and have their numbers.
  **Search** finds rows with all of the words in their text, file or origin.
- **Clear** removes what games printed, and so does pressing **Play** or **Play in Editor**. Problems cannot be cleared:
  they go away by themselves once they are solved.

Everything updates by itself: the code when a file is saved, the scene as it is edited. Problems do
not stop Play or a build. Scenes and prefabs that are not open are not checked. The Console does not
have what packages print in [consoles of their own](editor-packages.md#consoles), or messages of games on
a [phone](#test-on-a-phone).

## Hierarchy

The objects of the scene as a tree, children indented below their parent with an arrow to collapse
them. Objects of prefab instances are blue; names of objects with overrides are bold, as are
objects added to an instance and objects that something was removed from.

- Click selects, `Ctrl`+click adds or removes, `Shift`+click selects a range, and dragging from
  next to the names or below the rows draws a selection box. `Ctrl+A` selects all.
- With the Hierarchy active and no text field focused, `↑` and `↓` select the previous or next
  visible object. With no visible selection, `↑` starts at the last row and `↓` at the first.
  `←` collapses the selected object's children or selects its parent if the row is already
  collapsed or has no children. `→` expands its children. The collapse state is saved per scene
  in `.easel/user.json` under `scenes`, in that scene's `collapsed` list of object IDs.
- Selecting objects in the Scene view, by a click or a box, expands everything they are inside and
  scrolls to the one selected last. A search stays as it is, and can leave them out.
- Double-clicking an object frames it in the Scene view. Double-clicking its name, or `F2`,
  renames it. `Enter` or a click elsewhere accepts the name, `Esc` does not. A click on another row
  also selects that one, and so it does with files in the Project panel. Renaming with `F2` or
  **Rename** shows the Hierarchy, expands what the object is inside, and ends a search that leaves
  the object out.
- Dragging a row onto another makes it a child of that one; above or below it, it moves there. A
  row that is not selected is taken by its name or icon. Dragging a row into a folder of the
  Project panel makes a prefab ([Prefabs](#prefabs)).
- Dragging a mesh, sprite or prefab from the Project panel into the Hierarchy adds it.
- Dragging a component header from the [Inspector](#inspector) onto a row moves that component to
  the row's object. Holding `C` when the mouse is released copies it instead, so the object it
  came from keeps it; the name next to the mouse then reads **Copy** …. `C` can be pressed before
  or during the drag. The component keeps its values and whether it is enabled, and goes last on
  the new object. The selection stays as it is, and one undo takes it back. With several objects
  selected, the new object gets the values of the one selected last, and a move takes the
  component from all of them. An object that has a component of that kind already does not take
  another (a message says so), and the Transform cannot be dragged. `Esc` cancels.
- The **+** button, and right-clicking, open the create menu: **Create Empty**, **Camera**,
  **Light** ▸ Directional Light, Point Light, Spot Light (an object named like that, with a Light
  component of that `lightType`), **Particle System** (a flame that plays in the Scene view while selected),
  **Audio** ▸ Sound, Audio Listener (an object with a Sound or
  Audio Listener component), and **3D Object** ▸ Cube, Sphere, Capsule, Cylinder, Cone, Plane,
  Torus, and **UI** ▸ Screen, Overlay Screen, Panel, Image, Text, Button, Group, Layout Group, Scroll View
  ([templates](world-ui.md#ui-templates) of UI in the world or over the window). Each entry has a small icon before its
  name, the one its object gets in the tree (the meshes show their shape; **3D Object** a mesh;
  **UI** and its entries the UI window). Right-clicking an object makes the new one its
  child. The other entries of the right-click menu have no icons, except the colors in **Color**.
- The icon of a row shows what the object has: a window with a button for any
  [UI component](world-ui.md) (**Screen**, **Element**, **Button**, **Layout Group** or
  **Scroll View**), a camera for a Camera component, a light bulb for
  a Light, a speaker for a Sound, headphones for an Audio Listener, sparks for a Particle System,
  a picture for a Sprite
  (in that order if there are several), and a cube otherwise. Prefab instance roots keep
  their prefab icon.
- Right-clicking an object also has **Cut**, **Copy**, **Paste** (next to it), **Paste As Child**,
  **Rename**, **Disable** (or **Enable**, for the selected objects), **Duplicate**,
  [**Duplicate Linked**](#scene-view), **Replace With…**, **Delete**, **Color**, **Transform** ([these actions](#transform-actions)), and
  for prefab instances the **Prefab** menu. Right-clicking empty space or the scene's row at the top
  has **Paste**.
- **Expand All** and **Collapse All** in the right-click menu show or hide the children of the
  selected objects and of everything inside them. Right-clicking the scene's row at the top, or empty
  space, does it for all objects of the scene (in prefab mode, of the prefab). They are greyed out
  when there is nothing to change and while searching. Undo does not take them back.
- **Color** ▸ **Red**, **Orange**, **Yellow**, **Green**, **Teal**, **Blue**, **Purple** or **Gray**
  colors the background of the rows of the selected objects, like the layers of Photoshop. Objects
  inside them take on the color, unless they or something closer around them has a color of its own;
  a row that is moved out loses it. **No Color** takes an object's own color away, so it shows the
  one of what it is inside again: a row inside a colored one cannot be without color. A check mark
  shows the object's own color. A selected row is blue as usual, and shows its color at its right
  end. Colors change nothing but these rows: not the Scene view, not the Inspector, and never the
  game. They are saved in the scene or prefab as
  [`hierarchyColor`](scene-format.md#hierarchy-colors), so everyone on the project sees them, and
  can be undone. On a prefab instance a color is not an override: a new instance starts with the
  colors in the prefab, and after that changing one does not change the other. Colors other than
  these eight are not possible.
- **Replace With…** swaps the selected objects for something from the project. It opens a window
  titled **Replace _Name_ With** (**Replace Selected Objects With** for several) with the
  [Project panel](#project-panel): the folder tree, tiles, zoom, **Search** and the **Type** list,
  with nothing that changes files. Only what becomes a GameObject of its own is listed, besides
  folders to look in: **Prefabs** (an instance), **Meshes** (built-in ones and `.mesh.glb` files,
  an object with a Mesh Renderer) and **Sprites** (an object with a Sprite component). The list
  of types holds only these three, and search only finds them; it starts in **Assets**. Select
  one and use **Replace**, or double-click it, or press `Enter` on it, to choose it; the **X**
  and `Esc` close the window and change nothing. Nothing in the window opens, drags, renames or
  right-clicks, and the Inspector keeps showing the objects. Each selected object (not the ones
  inside another selected object) is replaced by a new object with the same parent, the same
  place among its siblings and the same local position, rotation and scale. The new object has
  the name of what it was made from, with ` (1)` and so on only if a sibling has it already, and
  is switched off if the old one was. The old object goes with its children, and its components
  and scripts are not copied. The new objects are selected, and one undo brings the old ones
  back. The root of the open prefab cannot be replaced (the entry is disabled if that is all that
  is selected), and a prefab that would end up inside itself in prefab mode gets a message
  and nothing changes.
- The root of a prefab instance whose prefab file exists has a blue arrow (**›**) at the very end of
  its row, after the eye, always shown. Clicking it opens the prefab in
  [prefab mode](#prefab-mode) with the scene greyed out around it; it does not select the row.
- Objects that are disabled, and everything inside them, are drawn dimmed.
- The **Search** field next to the **+** button filters the tree. Each word typed has to be part
  of the object's name, one of its tags, the name of one of its components (`camera`, `mesh
renderer`) or the name of one of its scripts (`playerController` or `player controller`), in
  any case; a word may match something different from the others. Matching objects are listed
  with the objects they are inside, which are dimmed, and everything is expanded whatever was
  collapsed. Without a match it says "No objects match". `Esc` in the field clears it. Selecting,
  renaming and the context menu work on the filtered rows as usual. Arrow keys move among those
  rows while the tree is in use, and search keeps the matching branches expanded. The filter stays
  when objects change and when another scene is opened. It is not remembered when the project is
  closed.
- Every row ends with an **eye** (only the **›** of an instance root comes after it): it shows when
  the pointer is over the row or the row is selected, and always once the object is hidden.
  Clicking it hides the object in the
  [Scene view](#scene-view): its meshes and those of all its children are not drawn, and the
  none of them have [icons](#component-icons). A hidden object has a crossed-out eye, in the accent
  colour; its children have a dimmed crossed-out eye, and can be hidden on their own as well, so
  they stay hidden when the parent is shown again. Clicking the eye does not select the row. If the
  row is selected, the eye hides or shows all selected objects. Hiding is only about the Scene view: the
  object stays enabled, is still in the Hierarchy, can still be selected there, and is in the game
  and in Play as usual. It is not part of the scene: it does not change the scene file, does not
  mark the scene as changed and cannot be undone. It is saved for you, the project and the scene
  ([Settings in `.easel/`](projects.md#settings-in-easel)), so the scene opens with the same objects
  hidden next time and others who work on the project are not affected. A new object, a copy or a
  prefab instance is not hidden.

New objects are named **GameObject**, **Camera** or the mesh's name, made unique among their
siblings with ` (1)`, ` (2)`… They are placed at the origin of their parent, or where they were
dropped in the Scene view.

## Scene view

A 3D view of the scene with an endless grid that fades with distance. It is only a view; the game
is seen through the scene's cameras.

| Do                  | How                                                                      |
| ------------------- | ------------------------------------------------------------------------ |
| Select              | Left-click a mesh or [UI](#clicking-ui); `Ctrl`+click to add or remove   |
| Box select          | Left-drag on empty space (`Ctrl` or `Shift` to add)                      |
| Look around         | Hold the right mouse button and drag                                     |
| Fly                 | Hold the right mouse button + `W` `A` `S` `D` `Q` `E`; `Shift` is faster |
| Right-click menu    | Right-click, without moving the mouse                                    |
| Orbit               | `Alt` + left drag                                                        |
| Pan                 | Middle drag (`Shift` triples the speed while held)                       |
| Adjust fly speed    | Mouse wheel up to go faster, down to go slower                           |
| Zoom while framed   | Mouse wheel after framing the selection                                  |
| Frame the selection | `F`                                                                      |
| Vertex snap         | Hold `V`, drag from a vertex onto another ([how](#vertex-snapping))      |

### Clicking UI

A click also selects the object of a [UI Element](world-ui.md#element) that shows something where
you click:

- An **image** Element anywhere in its rectangle, with or without an **Image**, also where the
  picture itself is see-through. One whose **Color** has an opacity of 0 cannot be clicked, unless it has
  a [border or gradient](world-ui.md#round-corners-border-and-gradient) to be seen.
- A **text** Element on the block of its text (as wide as its longest line and as high as its lines,
  placed by **Alignment**), not on the empty rest of its rectangle. So a click on the word of a
  Button's label selects the `Label`, and a click beside the word selects the `Button`. Text without
  a **Font** draws nothing and cannot be clicked.
- A **group** Element draws nothing and cannot be clicked, and neither can a Screen. Select them in
  the Hierarchy.
- UI in an [Overlay Screen](world-ui.md#overlay) is only in the [UI view](#ui-view).
- Where Elements overlap, the one drawn on top is selected (higher Screen **Priority**, then lower
  in the Hierarchy). The part of an Element that a **Mask** cuts off cannot be clicked.
- A mesh in front of the UI takes the click; UI in front of a mesh, or lying on it, takes it from
  the mesh.
- Disabled and hidden Elements cannot be clicked.

Box select takes every image and text Element that the box touches where it can be clicked, with these
differences:

- Of an Element and what is inside of it, only the outer one is selected, as the rest moves along. So
  a box over a Button selects the `Button` without its `Label`.
- An Element that goes around the whole box, such as the panel that the box is drawn on, is left out if
  the box touches anything else. So a box can select the buttons on a panel. If nothing else is there,
  the one on top is selected, as by a click.

### UI view

The **UI** button in the toolbar of the Scene view shows only the UI that covers the window, which is what
is in [Overlay Screens](world-ui.md#overlay), flat and without the 3D scene. Click it again for the scene.
The button is blue while it is on. The 3D view never shows that UI, nor handles for it, as it has no place in
the world.

Easel opens the UI view by itself for what is only there:

- when you double-click an Overlay Screen or an Element in one in the Hierarchy, or press `F` with only such
  objects selected. One click only selects it, and its values are in the Inspector;
- when you create UI in an Overlay Screen with the **UI** menu, or add a prefab that is one;
- when you open a prefab that is an Overlay Screen, or a UI prefab from its instance in one. The 3D view
  is back when you leave the prefab.

In the UI view:

- All Overlay Screens lie on top of each other as in the game, in the order of their **Priority**, and equally
  high, wherever they stand in the scene. A grey outline shows where the window ends: one of the size of the
  **Resolution**, or of the [preview size](#preview-size-of-the-ui). Meshes, lights, icons, the grid, Screens in the world and what
  [packages](#sidebar-and-tools-of-packages) add to the Scene view are not there, except for sections of the
  sidebar that are [for UI](editor-packages.md#sidebar).
- The camera cannot be turned. Drag with the right or middle mouse button, or `Alt` + left drag, to move
  the view, turn the wheel to zoom to the mouse, and press `F` to see all of the selected UI. The 3D camera
  stays where it is meanwhile.
- [Clicks and box select](#clicking-ui), the [rect gizmo](world-ui.md#rect-gizmo) and undo work as in the
  scene. The **Rotate** tool has one ring, as UI stays flat. With several Elements selected, moves
  [snap](#snapping) by the **Move** step in units of the UI, whatever the snap mode is.
- An Overlay Screen cannot be moved, as its Transform means nothing in the game. Its squares only change the
  [preview size](#preview-size-of-the-ui). Change its **Resolution** in the Inspector.
- **UI** in the menus of a right-click creates in an Overlay Screen: that of the object clicked, or else the
  one on top. The first one is made if there is none. **Screen**, which stands in the world, is left out.
- Drop a [prefab](#prefabs) from the Project panel to add it where the mouse is, if its root has an **Element**.
  It goes into the Overlay Screen on top. One that is an Overlay Screen itself is added too. Nothing
  else can be dropped there.
- In [prefab mode](#prefab-mode), it shows the UI of the prefab, also if its Screen is only where the prefab is
  used, such as for a button. If the prefab was opened from an instance, the rest of that Overlay Screen is
  faint around it.
- If it is empty, a text says why: there is no Overlay Screen yet, all of them are off or hidden, or the
  open prefab has no such UI.
- The draw modes and the **Grid** button are not shown while it is on. Starting a tool of a package leaves
  the UI view. While a game runs with [Play in Editor](#play-in-editor), the button is grey: the Game tab
  shows the UI then.
- Easel remembers whether it is on in [`.easel/user.json`](projects.md#settings-in-easel). Nothing in the
  scene changes with it.

### Preview size of the UI

In the [UI view](#ui-view), the Overlay Screens can be shown for windows of other shapes and sizes, to see
whether the [anchors](world-ui.md#overlay) keep everything in its place on a phone, a tablet or a wide
monitor. It is only for looking and editing in the Scene view: nothing in the scene changes, not the
**Resolution** of a Screen either, there is nothing to undo, and the game and the Game tab do not know of it.

- The button beside **UI**, which is only there in the UI view, says **Preview**, or the size that is shown,
  such as **1080 × 2400**, and is blue then. It opens the choices:
  - **Resolution of the Screen** (default) shows each Screen in its own **Resolution**.
  - **Aspect ratio**: 16:9, 16:10, 4:3, 3:2, 21:9, 19.5:9, 20:9 and 1:1, with a shorter side of 1080 pixels.
  - **Resolution**: HD (1280 × 720), Full HD (1920 × 1080), QHD (2560 × 1440), 4K (3840 × 2160), Steam Deck
    (1280 × 800), Android phone (2400 × 1080), iPhone 16 (2556 × 1179) and iPad Air (2360 × 1640).
  - **Size**: any width and height from 50 to 10000 pixels. The round arrow swaps them, for a phone that is
    held upright. What is chosen after that is upright too.
- A choice moves the camera so that the whole window is seen.
- Or select an Overlay Screen and drag one of its white squares, with the **Move** or **Scale** tool. The
  middle of the window stays where it is.
- The UI is as large in the window as in the game, by the **Scale Blend** of each Screen. So sizes of the same
  aspect ratio look the same, such as Full HD and 4K.
- Elements can be edited meanwhile, and that changes the scene as usual. Values that belong to the size of the
  window, such as the **Width** of an Element that is no longer stretched, are those of the shown size.
- In [prefab mode](#prefab-mode), it works for prefabs that are an Overlay Screen. Others, such as a button, are
  shown in a Screen of the usual size.
- It is one size for all scenes, remembered in [`.easel/user.json`](projects.md#settings-in-easel)
  (`uiSize`). The notch and the round corners of a phone are not shown.

### Sidebar and tools of packages

[Packages](packages.md) can add to the Scene view. Without such a package, none of this is there.

- The **sidebar** has sideways tabs along the right edge of the view, usually one for each package
  with its title. Click a tab to show its sections, such as **Blocks** and **Cutouts**, in a box next
  to the tabs, and click it again to close that. `N` closes the box, and opens the tab that was used
  last. The box floats over the view and is only as high as its sections; if they are higher than the
  view, it scrolls. The view gizmo, camera preview and playback box move to the left of it. Click the
  title of a section to fold it, and drag the left edge of the box to make it 160 to 600 pixels wide.
  It starts closed and 260 pixels wide, and Easel remembers it for you and the project in
  [`.easel/user.json`](projects.md#settings-in-easel). Sections are about the scene, about UI or both, as their
  package says. Those about the scene, such as all of Map Prototyper, are not there in the [UI view](#ui-view),
  and those about UI are only there. A tab without any sections for the view is hidden, and if none is left, so
  is the sidebar. It is as you left it when you go back.
- The **tools** are a strip of buttons at the left of the view. Click one, or press its shortcut, to
  start it. While it is active, the left mouse button belongs to it: a click selects nothing, the
  gizmos are hidden, and a line at the bottom says how to use it. Looking around, flying, orbiting,
  panning and the wheel work as always, except that a tool can use the wheel itself. Click it again, press `Esc`, or choose **Move**, **Rotate** or
  **Scale** to end it. `Esc` during a drag only cancels the drag.

What tools and sections do to objects can be undone like everything else.

### While you use another window

While another window has the focus and the mouse is not over Easel, such as when you play the game,
the Scene view draws about 4 times per second instead of every frame. This leaves more of the
graphics card and the processor to the game.

- It starts after 2 seconds without the focus and the mouse. As long as Easel has the focus or the
  mouse is over its window, even if it does not move, every frame is drawn.
- The view is back at full speed as soon as the mouse is over Easel or its window gets the focus.
- Changes that come meanwhile, such as an image that is loaded or an object that the AI adds, appear
  within a quarter of a second. Particles of the selected objects still play smoothly.
- Nothing in the game or in the files of a project depends on it.
- To always draw every frame, turn off **Draw less while you use another window** in the
  [Settings window](#settings), in the **Scene View** tab.

### Moving the view and other controls

- Panning follows the fly speed: a drag of 1000 pixels goes as far as one second of flying, so
  the wheel speed sets the rate of both, and both are faster far from the orbit point. Close to
  the orbit point, where that would be too fast, a drag at `1×` instead moves what is there along
  with the mouse.
- **Look sensitivity** in the [Settings window](#settings) sets how fast the mouse turns the
  camera when looking around and orbiting.
- Looking around, panning and dragging the label of a number hide the mouse and keep it in place. On
  Windows, their movement comes straight from the mouse, so the mouse speed and acceleration set in
  Windows do not count for them.
- Framing the selection centers it at a distance based on its size. Right-drag then orbits that
  center, and the wheel zooms. Flying or middle-drag panning restores free look and wheel speed
  control. Reopening the scene also restores these controls.
- The size of an object is that of what it and its children draw. For UI it is the whole rectangle
  of each Element, whatever it shows, so `F` centers on the middle of the rectangle; a text is not
  framed by its letters. A framed Screen counts its whole rectangle too. Below a framed **Mask**,
  the parts it cuts off do not make the view wider.
- Wheel speed starts at `1×` and ranges from `0.1×` to `10×`. A wheel step up multiplies the
  speed by `1.15` and a step down divides by `1.15`. This sets the rate for keyboard movement,
  including `W` and `S` zoom in **Iso**. `Shift` triples that rate while held. The speed is
  remembered for you and the project, for all its scenes, as `cameraSpeed` (`0.1` to `10`,
  default `1`) in [`.easel/user.json`](projects.md#settings-in-easel).
  Scrolling to adjust speed shows a box in the center of the Scene view with the current multiplier to two decimal places, such as `0.72x`. It hides
  0.5 seconds after the last speed scroll and lets mouse input pass through. The indicator is
  transient editor UI with no field in the project files.
- The selection has a gizmo for the tool: arrows to move, rings to rotate, handles to scale. The
  [gizmo space](#gizmo-space) says which way the move arrows and rotate rings point. Gizmo handles
  only react to the left and middle buttons: the right button never grabs a handle, so holding it
  over a handle still looks around and flies.
- While a selected object has a parent, a small **white dot** marks the parent's position (its
  pivot), over everything in the scene and with every tool. It is the direct parent only. Several
  selected objects with the same parent share one dot, and an object inside another selected object
  adds none. The dot cannot be clicked or dragged. It shows only in the Scene view, never in the
  game. **Parent Dots** in the [Gizmos menu](#gizmo-visibility) hides it or makes it fainter.
- With exactly one object selected that has a UI [Element](world-ui.md#element), the **Move** and
  **Scale** tools show the [rect gizmo](world-ui.md#rect-gizmo) instead of arrows and handles: the
  Element's rectangle with a square on each corner and edge, and four
  [arrows](world-ui.md#anchor-arrows) that move its anchor. **Rotate** keeps its rings.
- A selected UI [Screen](world-ui.md#screen-bounds) is outlined in blue, with squares that change
  its **Resolution** next to the usual **Move** or **Scale** gizmo. With an object inside a Screen
  selected, that Screen is outlined in grey.
- **Right-clicking** the view (releasing the right button within 0.4 seconds and 4 pixels) opens the
  same menu as in the [Hierarchy](#hierarchy). With objects selected it is the menu of the selected
  objects, wherever in the view you click, and the create entries at its top put the new object
  inside the active one. With nothing selected it is the menu of empty space: the create entries,
  **Paste**, **Expand All** and **Collapse All**. The click does not change the selection. Moving
  the mouse with the button down, or holding it longer, is for flying the camera: it hides the mouse
  pointer and opens no menu. Pressing one of the flying keys meanwhile opens no menu either.
- **Duplicate Linked**, in that menu, first saves each selected top-level object that is not a prefab instance
  as a new prefab, `public/prefabs/<Name>.prefab.json` (`<Name> 1`, `<Name> 2`, … if the name is
  taken), turning the object into an instance of it, and then duplicates it, so the copy is an
  instance of the same prefab, placed next to the original and selected. Instance roots are only
  duplicated. It is one undo step; undoing it leaves the prefab file in the project. An object
  inside a prefab instance (not its root) cannot be duplicated linked: a notification asks for
  the root or to unpack it. See [Prefabs](scene-format.md#prefabs) for what linked instances share.
- **Selected object outlines** draw an orange line around the projected silhouettes of selected
  meshes. Overlapping silhouettes share one outline with no line between them. Meshes that are
  apart in the view each have their own outline. Select a mesh in the Scene view or select its
  GameObject in the Hierarchy. An outline follows the mesh in every draw mode, even
  behind other objects. Hidden and disabled meshes have no outline. The outline is drawn by the
  Scene view independently of **Gizmos** and has no field in the project files.
- Gizmo drags can snap to fixed steps, the grid, or the vertices, edges and faces of other objects,
  see [Snapping](#snapping), and objects can be put vertex to vertex, see
  [Vertex snapping](#vertex-snapping).
- A [particle system](scene-format.md#particle-system) plays only while its object is selected:
  other effects draw nothing and are marked by their icon alone. Selecting the parent of an effect
  does not play it. The game is not affected. The [playback box](#particle-playback) pauses, stops
  and loops the selected effects.
- Cameras, lights, particle systems, sounds and audio listeners have [icons](#component-icons),
  which show where they are and select their object.
- A selected camera shows lines around what it sees at the game aspect ratio (16:9 for automatic
  resolution filling the window, otherwise Width / Height, narrowed by the camera's viewport
  rect), up to 5 units away; an orthographic camera shows a box. The scene view ignores the
  camera's background, priority and viewport: it is always drawn by the editor camera. To see
  through a camera, use the [camera preview](#camera-preview).
- Disabled objects, and objects inside them, are not drawn, and neither are meshes whose Mesh
  Renderer is disabled. Disabled objects have no icons. Disabled objects can still be selected in
  the Hierarchy.
- Objects hidden with their eye in the Hierarchy, and objects inside them, are not drawn, cannot be
  picked or boxed in the view, and have no icons or camera lines.
- Drag a built-in mesh, a `.mesh.glb` file, a sprite or a prefab from **Project** into **Scene**. The object
  and its children appear as soon as the pointer enters the view and follow it until release.
  For a mesh or sprite, a white ring marks the pivot even while the asset loads.
- A prefab's root pivot follows the nearest visible mesh surface under the pointer in every
  draw mode, moving with each pointer move without waiting for the GPU. The prefab keeps its
  rotation and scale from the file. For example, dropping on the top of a cube that reaches
  `Y = 2.5` sets the prefab root's `position[1]` to about `2.5`.
- Drag a **Hierarchy** row into **Scene** to move that GameObject with its children. Dragging a
  selected row moves the selection together, keeping the spacing and parents.
- Meshes, sprites, Hierarchy rows and prefabs with no mesh under the pointer use the ground plane
  (`Y = 0`). If the viewing ray misses it or reaches it 500 units or more from the near plane,
  placement uses the Scene camera's orbit pivot. Leaving the view clears the preview. Returning
  resumes it, and `Esc` cancels the drag.
- Releasing in **Scene** adds or moves the objects in one undo step. Only the drop changes the
  scene. Saving writes the usual [scene objects](scene-format.md#a-scene) in
  `public/*.scene.json`, with the Transform's `position` relative to the parent. For example, a
  root dropped at `[3, 0, 2]` has `"position": [3, 0, 2]`. The preview has no saved fields.
- Drag a material from **Project** over a mesh to preview it on the part under the pointer.
  Move away to restore the previous material or release to set that
  [Mesh Renderer slot](scene-format.md#mesh-renderer) in one undo step.
- Above the view, from the left: the **Move**, **Rotate** and **Scale** tools (`W`, `E`, `R`), the
  [gizmo space](#gizmo-space) button (**Global**, **Local**, **Normal**, **View** or **Parent**, `X`)
  and the **Snap** button with its mode, base and steps ([Snapping](#snapping)). While the
  panel is too narrow for all buttons in one row, the gizmo space shows only its icon, and **Snap** only that
  of its mode, without the magnet and the text. If that does not fit either, they go on in a second row.
- Right of them: the draw modes with their menu arrow, **Grid**, and **Gizmos** with its arrow.
  These change only the Scene view. See [Draw modes](#draw-modes).
- **Grid** toggles the ground grid and its colored axis lines. The button, an icon of a grid on the ground, starts on and is blue
  while the grid is visible. It works in every draw mode, independently of **Gizmos** and
  [snapping](#snapping). Easel remembers the choice across scenes in the project in
  [`.easel/user.json`](projects.md#scene-view-settings).
- In the top right corner of the view, the **view gizmo** (a cube with an arm along each axis)
  shows which way the editor camera looks; click its arms for a fixed angle and its cube to switch
  between perspective and orthographic, see [View gizmo](#view-gizmo).
- The Scene view uses scene lights. Shadows are drawn only in **Rendered** mode, see
  [Draw modes](#draw-modes). All game layers are shown together for editing. Use Play to see
  [layer order and lighting](game-settings.md#render-layers).
- Meshes are drawn with their [materials and images](assets.md), as in the game, and with the engine's
  grey material where a Mesh Renderer names none, or one that is missing. Changes to these files are
  seen at once, also those made by other programs. A mesh whose file is missing is not drawn.
- [GSplat](scene-format.md#gsplat) objects draw their scan in every draw mode.
  Click the splat to select its object. Framing uses the scan's bounds after its file loads.
- [Sprites](scene-format.md#sprite) preview their frame or animation. Framing includes the
  current frame's bounds.
- Skinned meshes follow their bones, which are ordinary objects: select and rotate one to pose the
  model. Animations play only in the game. Bones have no shape of their own in the view, so they are
  selected in the Hierarchy.

### Transform actions

Quick ways to place the selected objects. They are in the radial menu of `Shift+S`, in
**GameObject ▸ Transform** of the menu bar, and in the **Transform** submenu of the right-click menu of the Scene view and of an object in the
Hierarchy. Each use is one undo step and only changes the Transform of objects (or, for **Align View
to Object**, only the view), so there is nothing new in scene files.

| Action                    | What it does                                                                                                                     |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Set Transform to View** | Puts the active object where the Scene view's camera is, turned the way the view looks. Scale stays                              |
| **Align View to Object**  | The other way round: the Scene view looks from the active object the way it faces. The object does not change                    |
| **Move to View Center**   | Moves the selection to the point in the middle of the view, which the camera orbits                                              |
| **Snap to Grid**          | Rounds each position to the grid: the **Grid** amount of [Snapping](#snapping), 1 unit by default, also with Snap off            |
| **Drop to Ground**        | Moves each object up or down until the lowest thing it and its children draw is at height 0; one that draws nothing gets `y = 0` |
| **Move to Active**        | Moves the other selected objects to the position of the active one (the one selected last). Needs two objects                    |
| **Move to World Origin**  | Moves the selection to `0, 0, 0`                                                                                                 |
| **Reset Transform**       | Position `0, 0, 0`, rotation `0, 0, 0` and scale `1, 1, 1`, all relative to the parent                                           |

- Positions and directions are those of the world, also for children. Only **Reset Transform** is
  relative to the parent.
- A selected object inside another selected one is left alone: it moves with its parent.
- **Move to View Center** and **Move to World Origin** move several objects as a group, keeping
  their places relative to each other: the middle of their positions goes to the target.
- A camera looks along its -Z axis. Directional and spot lights shine down their -Y axis, so
  **Set Transform to View** turns them to shine where the view looks, and **Align View to Object**
  looks along their light.
- The view cannot be rolled, so **Align View to Object** leaves out a tilt around the direction
  looked in. It keeps the view's own field of view (60°) and projection, not a camera's.
- Actions that cannot be used are greyed out in the right-click menus. The menu bar does not grey
  them out; there they do nothing without a selection.
- Not possible yet: dropping onto other objects (only onto height 0), or your own actions.

**Radial menu.** `Shift+S` with objects selected opens a pie menu around the mouse pointer, like
Blender's: eight rounded buttons in a circle, with the name of the active object (or the number of
objects) in the middle.

```
                  Align View to Object
     Snap to Grid                     Move to View Center
Move to World Origin        ○  Cube        Set Transform to View
     Reset Transform                  Move to Active
                     Drop to Ground
```

- Click a button, or click anywhere in its direction from the middle: the pointed one lights up.
- Or keep `S` held, move the mouse towards a button and let go.
- `Esc`, a right-click or a click in the middle closes it without doing anything.
- Without a selection `Shift+S` does nothing. Nor does it while flying the camera with the right
  button (there it flies backwards, faster), while typing in a field, or in the Version Control,
  AI Code and console panels. The menu's items and places cannot be changed.

### Component icons

Objects with these components are marked in the Scene view with a round icon at their position:

| Component       | Icon        | Checkbox in the Gizmos menu |
| --------------- | ----------- | --------------------------- |
| Camera          | Film camera | **Camera Icons**            |
| Light           | Light bulb  | **Light Icons**             |
| Particle System | Particles   | **Particle System Icons**   |
| Sound           | Loudspeaker | **Sound Icons**             |
| Audio Listener  | Headphones  | **Audio Listener Icons**    |

- An icon is always 26 pixels wide, however far away its object is, and is drawn over everything.
  There is none while the object is behind the view camera.
- Clicking an icon selects its object, also when a mesh is behind it; `Ctrl`+click adds or removes
  it. Box select takes the objects of the icons the box touches. The icons of the selection are
  blue and see-through, so the transform handles show through them.
- An object with several of these components has all their icons side by side, centred on its
  position, in the order of the table. A player camera with an Audio Listener shows a camera and
  headphones.
- A component has no icon while it is disabled (its header checkbox), or while its object or a
  parent is disabled or hidden with the eye in the Hierarchy.
- The icons only belong to the editor: they add nothing to scene files and are not in the game.
  Other components, and scripts, have no icon. An object can be given
  [one of its own](#scene-icons-and-labels).

### Scene icons and labels

Any object can be marked in the Scene view with an icon or a label with its name, so that you
always see where it is. That helps with objects that draw nothing, such as a spawn point.

- Select the object and click the **icon next to the Enabled checkbox** at the top of the
  [Inspector](#inspector). It opens a small window with **Label with the name** (eight colors),
  **Icon** (Circle, Diamond, Star, Heart, Flag, Pin, Target, Person, Door, Key, Shield, Sparkle,
  Warning, Question and Info), **Color** (red, orange, yellow, green, teal, blue, purple and gray)
  and **None**, which takes the mark away. A choice shows at once, and the window stays open to try
  others until you click elsewhere or press `Esc`. **Color** changes the icon or label the object
  has, or is for the icon you click next.
- The button shows the icon the object has, in its color (a tag for a label), and a cube without one.
  With several objects selected, a choice goes to all of them. Each choice is one undo step.
- An icon is a round badge of 26 pixels at the object's position, with the [component
  icons](#component-icons) of the object to the right of it. A label stands above the position, or
  above the component icons, with a tip that points there. It always shows the current name, cut off at
  220 pixels.
- Both keep their size however far away the object is, and nothing in the scene covers them. There is
  none while the object is outside of the view, while the object or a parent is disabled, or while it
  is hidden with the eye in the Hierarchy.
- Clicking or box-selecting an icon or label selects its object, like component icons. The selected
  one has an outline.
- They are only in the Scene view: not in the camera preview, Play or a build. They are saved in the
  scene or prefab, so everyone who works on the project sees them
  ([format](scene-format.md#scene-icons)). Instances of a prefab get its icon and can override it:
  the button then has a blue border, and right-clicking it can apply or revert the override.
- Images of your own cannot be icons, and the color of the label's text cannot be changed.

### Draw modes

Four icon buttons, joined as one element with an arrow (**▾**) at its end, set how the Scene view
draws meshes, as in Blender. Only one is on (blue); hover a button to see its name. They have no
text. The default is **Material Preview**.

| Button           | Draws                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| Wireframe        | Only the edges of meshes. Clicking a face still selects the object.                                       |
| Solid            | Lit surfaces in the engine's plain grey material, without shadows.                                        |
| Material Preview | Lit surfaces with their [materials and images](assets.md), without shadows.                               |
| Rendered         | Like Material Preview, with shadows from lights that cast them and [post-processing](post-processing.md). |

The arrow opens a menu with two checkboxes, both on by default:

- **Shadows** turns shadows off or on for **Rendered**; the other modes never draw shadows, and the
  choice is kept while you use them. Lights and meshes need **Cast Shadows** / **Receive Shadows** in
  their components for shadows to appear.
- **Post-Processing** shows the [effects](post-processing.md#in-the-editor) of the selected camera, or
  else of the first one in the scene that has any, in **Rendered**. The other modes never show them.

The mode and the checkboxes are remembered in
[`.easel/user.json`](projects.md#scene-view-settings).

While a game runs with [Play in Editor](#play-in-editor), the draw modes and **Shadows** are locked: they are grey,
and their tooltips say to stop the game first. The Scene view then shows meshes the way the game draws them, with
their materials and shadows. Choose **Rendered** before the start to see post-processing there too;
**Post-Processing** can then be turned off and on while playing. In the other modes it is locked as well.

### Gizmo visibility

The **Gizmos** button has no text: it shows an eye with a cursor arrow, like Blender's gizmo
switch, and its tooltip says **Hide all gizmos** or **Show enabled gizmos**. Click it to hide all
twelve kinds of gizmos at once. Click it again to show the kinds you enabled. The button is blue
while on. The arrow (**▾**) joined to it opens a menu below the arrow, with a checkbox for each
kind. Each row has a small icon of the kind and its name, and the checkbox on the right of the row,
after the name. The icon is faded while the checkbox is off. You can change its checkboxes while
the master switch is off.

- **Transform Handles** shows the Move, Rotate and Scale handles on selected objects, and the
  [rect gizmo](world-ui.md#rect-gizmo) of a UI Element with the arrows of its anchor, and the squares of a
  [Screen](world-ui.md#screen-bounds). Hidden handles cannot be dragged. You can still edit
  transforms in the Inspector or use vertex snapping. The outlines of Screens have no checkbox of
  their own: only the master switch hides them.
- **Parent Dots** shows the white dot on the parent of a selected object. The **Parent Dot Opacity**
  slider below the checkbox sets how visible it is, from 0% to 100% in steps of 5%, and starts at
  100%. It is grey while **Parent Dots** is off.
- **Object Icons and Labels** shows the [icons and labels](#scene-icons-and-labels) that objects were
  given.
- **Camera Icons**, **Light Icons**, **Particle System Icons**, **Sound Icons** and **Audio
  Listener Icons** each show one kind of [component icon](#component-icons), which you can click or
  box-select. With an icon hidden, select its object in the Hierarchy, or in the view by its mesh
  if it has one.
- **Camera Frustums** shows the outline of a selected camera's view.
- **Colliders** draws the [physics shapes](physics.md) of selected objects over the scene, green
  for solid objects and amber for triggers. It includes the default capsule of a Character
  Controller. The colliders of all objects inside a selected object, however deep, show too, but
  fainter. Other objects show no outline. The **Child Collider Opacity** slider below the checkbox
  sets how visible those inside are, from 0% to 100% in steps of 5%, and starts at 40%. At 0% they
  are not drawn, and only the selected objects show their own. It is grey while **Colliders** is off.
- **Particle Shapes** shows the [emitter shape](#particle-shape) of selected particle systems and
  its handles.
- **View Gizmo** shows the orientation cube and projection control in the top right.

All twelve kinds and the master switch start on. The **Grid** button controls the grid separately.
Vertex snapping markers still appear while using that tool. Choices apply across scenes in the
open project and are remembered in [`.easel/user.json`](projects.md#scene-view-settings).

### Camera preview

While a selected object has a [Camera](scene-format.md#camera) component, a box in the bottom
right corner of the Scene view shows a still picture of what that camera sees in the game, under
the object's name. With several such objects selected, it shows the one selected last. The
[particle playback box](#particle-playback) sits below it when both show.

- The picture has the shape of the camera's frustum lines: the game's resolution (16:9 for
  automatic resolution filling the window), narrowed by the camera's `rect`. It is at most 320
  pixels wide, 40% of the view's width and 35% of its height, and is left out in a view too small
  for 32 pixels a side.
- It uses the camera's `fov`, `near`, `far`, `projection`, `orthoHeight`, `clearColor`, `layers`
  and `frustumCulling`, its [post-processing](post-processing.md), the scene's
  [environment](scene-format.md#scene-settings), the materials and shadows, whatever the [draw mode](#draw-modes) is. The grid, gizmos, icons and
  outlines are not in it.
- It shows what the game has: objects hidden with their eye are in it, and disabled ones are not.
  Particle systems with **Autoplay** on appear as they are a moment after the start; those with it
  off are not shown. It also shows a camera that is disabled, or on a disabled object.
- It is a picture, not a running game: scripts, physics and animations do not run. It is drawn
  again after the scene, the selection or the project's files change, for example while the camera
  is dragged with a gizmo.
- The camera is shown alone: other cameras of the game, drawn under or over it by their
  **Priority**, are not in the picture, and `clearColorBuffer` and `clearDepthBuffer` are always
  on. Draw order between custom [layers](game-settings.md#render-layers) is not shown; use Play.

The box has no checkbox in the Gizmos menu, saves nothing and does not react to clicks. For the picture of all
cameras in a panel of its own, see [the Game tab without a game](#the-game-tab-without-a-game).

### Particle playback

While the selection has an enabled [Particle System](scene-format.md#particle-system) that is shown
in the view, a box in the bottom right corner of the Scene view controls its preview. It names the
object, or says how many effects it controls, such as `2 particle effects`; its buttons act on all
of them together. Hover a button to see its name.

| Button           | Does                                                                        |
| ---------------- | --------------------------------------------------------------------------- |
| **Play / Pause** | Pauses the effects as they are, or resumes them. Restarts one that finished |
| **Stop**         | Removes the particles. **Play** then starts from the beginning              |
| **Loop**         | Blue while on. Repeats the effects, or plays them once and lets them end    |

**Loop** starts as the component's **Loop** field says (on only if every selected effect has it on).
Clicking it changes the preview only: nothing is written to the scene, and the game still uses
`loop`. Changing the selection of effects sets the box back to playing, with **Loop** as the
components say. Edits of an effect keep the box's state: a stopped effect stays stopped, and a
paused one shows its new settings and stays paused. **Restart Preview** in the Inspector replays
the effects and sets the box to playing. The box is shown whatever the **Gizmos** switch says, and
has no field in the project files. Not possible yet: scrubbing to a time or changing the speed.

### Particle shape

A selected object with an enabled [Particle System](scene-format.md#particle-system) shows, in
light blue lines drawn over everything, the shape its particles start from: three circles for a
**Sphere**, the twelve edges for a **Box**. With several effects selected, each shows its own.

With exactly one object selected, the shape also has a light blue square at both ends of its X, Y
and Z axes. Drag a square away from the middle to grow the shape, towards it to shrink it:

- On a sphere, every square sets **Radius** (`emitterRadius`, 0 to 1000).
- On a box, the two squares of an axis set that width of **Box Size** (`emitterExtents`, 0 to 1000
  each). The box stays centred on the object, so both sides move.
- While [snapping](#snapping) is on, or `Ctrl` is held, the radius or width goes in whole steps of
  the Move amount. Sizes are saved with at most three decimals.
- The running effect takes the new size without restarting. A drag is one undo step, **Resize
  Emitter**.
- A square that would be within 8 pixels of the middle is not shown, such as one on an axis seen
  end on, or all of them at a size of 0: set the size in the Inspector then.

The handles work with every tool, next to the Move, Rotate or Scale gizmo, and do not change the
Transform. The shape is drawn where the game spawns particles: without **Local Space**, a sphere
ignores the object's rotation and scale, and a box follows the object's rotation and its own
scale, but not the scale of its parents. With **Local Space**, the sphere is turned and scaled
with the object, and a box gets its own rotation and scale applied a second time. A disabled or
hidden effect has no shape. The shape's kind is chosen in the Inspector only.

### View gizmo

The view gizmo, in the top right corner of the Scene view, works like Unity's Scene Gizmo. A small
grey cube sits in the middle, with six cones around it, one along each world axis, their points
towards the cube. It turns with the editor camera, so it always shows where the world axes point.

- The cones of the positive axes are coloured, with a letter beyond them: **X** red, **Y** green,
  **Z** blue. The cones of the negative axes are grey and have no letter. A cone under the pointer
  turns yellow.
- A cone that points almost straight at you fades out, so it does not hide the cube; while it is
  faded it cannot be clicked. That is the side you already look from.
- Under the gizmo a label names the projection: **Persp** (perspective) or **Iso** (orthographic).
  When the camera looks straight along an axis, the label starts with the side's name, for example
  **Top · Iso** or **Right · Persp**.

| Do                                | How                                               |
| --------------------------------- | ------------------------------------------------- |
| Look from one side                | Click a cone (or its letter)                      |
| Switch perspective / orthographic | Click the cube, or the label under it             |
| Back to the default angle         | `Shift`+click the cube (also back to perspective) |
| Orbit                             | Left-drag the gizmo, like `Alt` + left drag       |
| Move the view as usual            | Right, middle or `Alt` + left drag over it        |

A click on a cone turns the camera, over a quarter of a second, to look at the scene from that
side. The camera keeps what it looks at (the pivot) and its distance; only the direction changes.
The wheel and panning still work during the turn; looking around or orbiting stops it where it is.

| Cone | Side     | Camera is on | Looks along | Up the screen | Right on the screen |
| ---- | -------- | ------------ | ----------- | ------------- | ------------------- |
| +Y   | `Top`    | +Y           | -Y          | -Z            | +X                  |
| -Y   | `Bottom` | -Y           | +Y          | +Z            | +X                  |
| +Z   | `Front`  | +Z           | -Z          | +Y            | +X                  |
| -Z   | `Back`   | -Z           | +Z          | +Y            | -X                  |
| +X   | `Right`  | +X           | -X          | +Y            | -Z                  |
| -X   | `Left`   | -X           | +X          | +Y            | +Z                  |

**Front** looks the way a new camera does, along -Z. After a side is chosen the camera can be
moved as usual; orbiting leaves the side, and looking up or down is limited to 89.9° again. The
default angle, which a newly opened scene starts with too, looks down at the pivot from 25° above,
turned 35° to the right of Front.

In **Iso**, objects stay the same size at every depth and parallel lines stay parallel. Hold the
right mouse button and use `W` to zoom in or `S` to zoom out. The wheel also zooms after framing
the selection. Zoom resizes the view. When zoomed far out, the camera also steps back along its
view direction, which does not change the picture, so the ground and the objects near you are not
cut off. Below about 3° from level, the ground can still be cut off near the edge of the screen.
In **Persp**, `W` and `S` fly forward and back.

Switching projection matches the view scale at the depth of the nearest mesh bounds under the
center of the view. When the center ray misses the scene meshes, it matches at the pivot. To get a
flat front, top or side view, choose the side and switch to **Iso**.

Only the editor camera changes: the Camera components of the scene, their fields and the game are
untouched, and nothing is written to the scene. The angle is remembered per scene like any camera
move. The projection is remembered for you and the project, for all its scenes, as `orthographic`
in [`.easel/user.json`](projects.md#settings-in-easel) (default `false`, perspective): the project
opens in the projection you left it in. The per-scene
`camera.distance` in `.easel/user.json` stores the perspective-equivalent distance for either
projection. Not possible yet: a menu of the sides (Unity's right-click menu), locking the angle,
and moving or hiding the gizmo.

### Gizmo space

The gizmo space button above the Scene view, next to the tools, shows the space's icon and name and an
arrow (**▾**). Clicking it opens a menu of the five spaces, like Blender's transform orientations;
the current one is highlighted, and clicking one chooses it. `Up`, `Down`, `Home` and `End` move
through the menu and `Esc` closes it. The space says which way the arrows of the **Move** gizmo
and the rings of the **Rotate** gizmo point, and so along which axes they move and turn the
selection. The active object is the one selected last.

- **Global** (the default): the world's X, Y and Z. The gizmo is in the middle of the selection,
  and all selected objects move together and turn together around that middle.
- **Local**: the active object's own axes. The gizmo is on the active object, and each selected
  object moves along its own axes and turns about its own axes, around its own position.
- **Normal**: the active object's own axes, used for all selected objects. The gizmo is in the
  middle of the selection, and all move and turn together, as in Global.
- **View**: the Scene view camera's axes: X points right on the screen, Y up and Z toward you.
  The gizmo turns as the camera moves; otherwise it works as Global.
- **Parent**: the axes of the active object's parent, or the world's if it has no parent. Otherwise
  it works as Global.

With one object selected, **Local** and **Normal** are the same. The **Scale** gizmo always uses
the objects' own axes, whatever the space. Easel has no surface-normal orientation: **Normal**
follows the object, not a face under it, and custom orientations cannot be made yet.

`X` switches between **Global** and the space other than Global chosen last (**Local** until
another is chosen), as does **Edit ▸ Toggle Global Space**. The space is kept per user in
[`.easel/user.json`](projects.md) as `space`.

### Snapping

The **Snap** button (a magnet) above the Scene view makes gizmo drags snap; it is blue while it is on.
Holding `Ctrl` while dragging a gizmo snaps that drag while the button is off, in the same way as
the button would; letting go of `Ctrl` stops snapping from the next mouse move on.

The **Rotate** and **Scale** gizmos always snap in steps, counted from where the drag started:

- **Rotate**, step `15`° by default: the angle turned around the ring.
- **Scale**, step `0.1` by default: how much the scale factor changed, so the scale becomes 1, 1.1,
  1.2… times what it was.

What the **Move** gizmo snaps to is the snap mode, of which one is chosen at a time:

| Mode                   | `mode` in the file   | Where a move goes                                                                                                                    |
| ---------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Increment**          | `increment`          | In whole steps from where the drag started (the default). Step **Move**, `1` unit by default                                         |
| **Grid**               | `grid`               | Onto the points of a grid in world space, wherever the drag started: whole multiples of **Grid size**, `1` unit by default           |
| **Vertex**             | `vertex`             | Onto the vertex nearest the pointer, within **Distance**                                                                             |
| **Edge**               | `edge`               | Onto the edge nearest the pointer, within **Distance**, at the point nearest the pointer                                             |
| **Face**               | `face`               | Onto the surface, at the point under the pointer                                                                                     |
| **Volume**             | `volume`             | Halfway through the object under the pointer: between where the line of sight enters it and where it first leaves it                 |
| **Edge Center**        | `edge-center`        | Onto the middle of the edge nearest the pointer, within **Distance**                                                                 |
| **Edge Perpendicular** | `edge-perpendicular` | Straight across to an edge, meeting it at a right angle: the edge nearest the pointer, within **Distance**, that such a way leads to |
| **Face Center**        | `face-center`        | Onto the middle of the face under the pointer                                                                                        |

An object at x = 0.3 moved in **Increment** with a step of 1 goes to 1.3, 2.3…; in **Grid** it goes to
1, 2….

**Snap base** says which point of the selection lands there. It matters in every mode but
**Increment**:

- **Closest** (`closest`, the default): the vertex of the selected objects and their children that
  was nearest to the target when the drag started. So a cube dragged from the left onto a corner of
  another touches it with its own right side. In **Grid** it is, on each axis, the side of the
  selection's bounds that is nearer to a grid line. Sprites and skinned meshes count with the corners
  of their bounds, and objects without any of these with their position.
- **Center** (`center`): the middle of the bounds of the selected objects and their children.
- **Median** (`median`): the average of the positions of the selected objects.
- **Active** (`active`): the position of the active object, the one selected last.

How the modes that snap to other objects (all but **Increment** and **Grid**) work:

- What counts is where the pointer is, not where the selection is: drag the gizmo until the pointer
  is over the vertex, edge or face. While there is nothing to snap to, the selection follows the
  pointer without snapping.
- The target is marked in the Scene view: a blue square on a vertex, a diamond on an edge, which is
  drawn as a blue line, and a circle on a face or in a volume.
- **Distance** is in pixels on the screen, `24` by default. **Face**, **Volume** and **Face Center**
  do not use it: the pointer has to be over the object.
- The center handle of the Move gizmo puts the base exactly on the target. An arrow only moves along
  its axis, so the base becomes level with the target on that axis; a square does so on its two
  axes. In **Grid**, with an arrow that is turned (by the [gizmo space](#gizmo-space)), the world
  axis that the arrow is nearest to goes on the grid.
- Edges and faces are those that are seen, not the triangles a mesh is made of: a cube has 12 edges
  and 6 faces, a plane 4 and 1. A round mesh has a face for each flat part.
- Vertices and edges behind the surface under the pointer are left out. The moving objects and their
  children are never snapped to, and neither are objects that are disabled or hidden, skinned
  meshes, sprites, UI Elements, GSplats or the scene around an open prefab.
- With several objects in **Local** space, each moves along its own axes, and the base is taken from
  the active object alone.

The limits are 0.001 to 1000 units for **Move** and **Grid size**, 0.1 to 180° for **Rotate**, 0.001
to 100 for **Scale** and 1 to 500 pixels for **Distance**.

The arrow (**▾**) joined to **Snap**, as one element with it, opens the snap options. Opening them or
changing something in them does not turn snapping on or off:

- **Snap to**: a list of the nine modes, each with its icon. The icon of the chosen mode is also shown
  on the **Snap** button, whose tooltip says what it does.
- **Snap base**: **Closest**, **Center**, **Median** or **Active**. It is dimmed in **Increment**,
  which does not use it.
- **Properties**: the numbers of the chosen mode, which are **Move** in **Increment**, **Grid size**
  in **Grid** and **Distance** in **Vertex**, **Edge**, **Edge Center** and **Edge Perpendicular**,
  and in every mode the steps **Rotate** and **Scale**. Each mode keeps its number while another is
  chosen; the four modes with a **Distance** share it.

A mode or base applies when it is clicked, or chosen with the arrow keys. A number applies on `Enter`
or when the field loses focus. A number outside the limits is set to the nearest limit, and something
that is not a number above 0 is ignored. A comma works as the decimal separator. The options stay open
until `Esc` or a press of any mouse button elsewhere.

Whether and how to snap is remembered for you and the project in
[`.easel/user.json`](projects.md#snap-settings). Snapping changes only how gizmos drag: numbers typed
or dragged in the Inspector are not snapped, and the grid that is drawn does not change with **Grid
size**. A move never turns the selection to fit a surface, rotations and scale do not snap to other
objects, and only one mode can be on at a time. To take a certain vertex of an object and put it onto
another without choosing a mode, use [vertex snapping](#vertex-snapping).

### Vertex snapping

Holding `V` with the pointer over the Scene view moves objects by their vertices (the corners of
their meshes) onto the vertices of other objects, so they meet with no gap. For example, to put two
planes edge to edge: select one plane, hold `V`, press the left button on its corner, drag to the
corner of the other plane and let go.

- Only the vertices of the selected objects (and of their children) can be taken; select the object
  first. With nothing selected, `V` shows no squares. Other objects are only snapped onto.
- While `V` is held, the vertices of the selected mesh under the pointer that are within 90 pixels of
  it get small white squares (12 at most), and the vertex nearest the pointer gets a larger one. With
  no selected mesh under the pointer, a vertex of a selected mesh within 24 pixels can be taken, so
  corners can be taken from just outside the mesh. Vertices on the far side of a mesh count too.
- Pressing the left button takes the vertex with the larger square. All selected objects move
  together (children with their parents); the selection does not change. Gizmo handles are ignored
  while `V` is held over a selected mesh.
- Dragging moves the objects so the taken vertex is under the pointer, at the same distance from the
  camera. When the pointer is over another mesh, or within 24 pixels of a vertex of one, the taken
  vertex jumps exactly onto that mesh's vertex nearest the pointer: its square turns blue. The
  moving objects themselves and their children are never snapped to.
- With [snapping](#snapping) on, or `Ctrl` held, the free moves (not onto a vertex) go in whole
  **Move** steps along the world axes in the mode **Increment**, and put the taken vertex on the grid
  in **Grid**. The other modes do not change them.
- The drag ends when the button is let go, even if `V` was let go before. The whole drag is one
  undo step, **Vertex Snap**. Only the position changes, never the rotation or scale, and it is
  written to the objects' Transform like a move with the gizmo.
- Only meshes that are drawn count: not those of objects hidden with their eye, disabled objects or
  disabled Mesh Renderers. In **Wireframe** the faces count as in the other draw modes. Cameras have no
  vertices, and neither do skinned meshes that follow their bones. `V` does nothing while typing in a
  field, or together with `Ctrl` (`Ctrl+V` pastes). To snap onto edges, faces or their middles, drag
  the Move gizmo in one of the [snap modes](#snapping).

## Inspector

Shows what is selected: objects, or a file of the Project panel.

For objects it has a header with a checkbox (**Enabled**), a button with the object's
[scene icon](#scene-icons-and-labels), the **Name** field and the checkbox **Static**, then a block for
each component with a header (an arrow to collapse it, a checkbox that enables the component, its
name, and a **⋮** button for the component menu) and its fields ([components](scene-format.md#components),
[scripts](scripts.md#in-the-inspector)). At the bottom is
**Add Component**.

- The checkbox of an object switches it off together with all of its children, which keep their
  own checkbox as it is. Every component has one except the Transform, which is part of the object
  and is off with it. A disabled Mesh Renderer is not drawn, a disabled Camera does not render, a
  disabled script does not run. With several objects selected, a checkbox that differs between them
  is shown as a dash; clicking it sets all of them.

- **Static**, right of the name, says that the object and everything in it never moves in the game. It is
  off for new objects. Tick it on the parent of a map instead of on every wall: objects in it show it
  ticked too, and their tooltip names the parent. Untick it on an object in there that does move, such as
  a door. In the editor nothing else changes: static objects can be selected, moved and edited as before.
  [How it is saved, and what it is for](scene-format.md#static-objects).

- Below the name (and the prefab bar) is **Tags**: the object's tags as labels, each with a **×**
  that removes it, and a field **Add tag**. `Enter` or a comma adds what was typed; several tags
  can be typed at once, separated by commas. `Backspace` in the empty field removes the last tag.
  Tags are case sensitive; scripts find objects by them with `entity.findByTag('enemy')`. With
  several objects selected it shows the tags they all have, and adds or removes tags on all of
  them. [How tags are saved](scene-format.md#objects).
- With several objects selected, a field edits all of them. Components that not all of them have
  are not shown, and values that differ show "—".
- A field for an asset (a mesh, material, texture, sprite, font, sound, splat, animation clip or
  graph, or a script's `asset` attribute) shows the icon and name of the file (hover for its path),
  **None** (**Default** for a material slot), "—" when selected objects differ, or
  `Missing (<path>)`. A round **target** button is next to it, and most fields, script attributes
  too, have one more button that shows the chosen file in the Project panel.
- There are three ways to set it: drag a file from the [Project panel](#project-panel) onto it
  (a prefab instance dragged from the Hierarchy stands for its prefab file, if the field takes
  that), click it to search, or use the target button. A file the field does not take is refused
  with a message.
- Clicking the field opens a searchable menu like that of **Add Component**: **None** or
  **Default** on top, then the folders of the files the field takes (built-in meshes are in
  **Built-in**). Typing finds files in every folder by name or folder, and shows the folder after
  each name. `↑`/`↓` move, `Enter` chooses, `→` opens a folder, `←` or `Backspace` in the empty
  search goes back, `Esc` closes.
- A field for an object (a script's `entity` attribute, a joint's connected body, **Root Bone**…)
  works the same: drag an object from the Hierarchy onto it, or click it to search all objects of
  the scene by name or parents. The parents are shown after each name.
- The menu of a script's `entity` attribute has two tabs. **Scene** shows the objects of the scene
  as a tree, **Assets** the [prefabs](scripts.md#prefabs-in-entity-attributes) of the project in
  their folders. **Scene** first lists the objects at the top of the Hierarchy, in its order. Click
  an object to choose it, whether it has children or not. One with children also has a **▸** button
  at the right of its row (or press `→` on it) that lists its children instead, which open the same
  way. The line above the list, such as **‹ Player / Head**, goes back up a level, as do `←` and
  `Backspace`. A search finds objects at every depth and shows their parents after their names.
  **None** is on both, and a search looks only in the open tab. Click a tab or press `Tab` to switch.
  It opens on **Assets** if the field holds a prefab. A prefab can also be dragged from the Project
  panel onto the field. Other object fields, such as a joint's connected body, have no tabs and
  take only objects of the scene.
- The target button opens a window titled **Choose _Field_** (such as **Choose Material**) with the
  [Project panel](#project-panel): the folder tree, tiles, zoom, **Search** and the **Type** list,
  with nothing that changes files. It lists only what the field takes, besides folders to
  look in. **Search**, or a type in the **Type** list, shows matches from all folders at once. The
  window opens in the folder of the current value, with it selected, and in **Assets** if the field
  is empty or the values differ. Select one and use **Choose**, or double-click it, or press `Enter`
  on it. A field that can be empty has a button **None** (**Default** for a material slot) that
  clears it. The **X** and `Esc` change nothing. A choice is one undo step, on every selected
  object. The dropdowns of [Game Settings](game-settings.md) and the Scene Settings have no such
  button.
- For **Sprite** of a Sprite component and **Image** of an Element, that window also lists the single
  frames of sprites with more than one, each after its sprite and with a picture. The tooltip says
  which sprite a frame is from, and **Search** finds frames by their names. Choosing one sets the
  sprite and its frame together ([Using single pieces](assets.md#using-single-pieces-of-an-atlas)).
- Numbers can be typed, or changed by dragging their name to the sides, right for more: the name of
  the property, or the letter of an axis (**X**, **Y**, **Z**, **W**) or of the alpha of a color
  (**A**). The mouse pointer is a two-way arrow there. `Shift` makes it 10 times slower, also in the
  middle of a drag. Numbers stop at their limits, and whole numbers and those with a `step` move in
  steps. With several objects selected each changes by the same amount. One drag is one undo step.
  The name of a number with a slider cannot be dragged: use the slider.
- Click a color swatch to open the dark color picker below it. In a short window it can open above
  or beside the swatch. The picker has a large color square, a hue slider below it, the **R**,
  **G** and **B** number boxes in one row, and **Hex** in the next. A color with an opacity (alpha) also
  has an opacity slider below the hue, from see-through on the left to opaque on the right, and an
  **A** box beside **B**, and its swatch shows a checkerboard through it. It has no preset colors. Set the
  hue with the slider (0 to 360 degrees), then click or drag in the color square. Saturation
  increases to the right and brightness increases toward the top. With the square focused, use Left
  and Right for saturation or Up and Down for brightness. You can also type whole numbers from 0 to
  255 in **R**, **G** and **B**, or six hexadecimal digits in **Hex** (for example `#ff8000`). Valid
  colors apply immediately. Click the swatch again, press any mouse button outside the picker, or
  press `Enter` or `Esc` to close it. This lets you start navigating the Scene view with the same
  mouse press. With several selected values, the swatch shows a dash when the colors differ, and so
  does each of **R**, **G**, **B** and **Hex** that differs; typing in **R**, **G** or **B** changes
  only that channel on each of them. The
  **A** field beside the swatch edits the alpha from 0 to 1 too, without opening the picker. The
  [gradient of an Element](world-ui.md#round-corners-border-and-gradient) has one swatch and one picker
  for both of its colors. Colors are stored as arrays of numbers from 0
  to 1, for example
  `"color": [1, 0.502, 0]` in a [material](assets.md#materials) or
  `"clearColor": [1, 0.502, 0, 1]` on a [camera](scene-format.md#camera).
- Click a [curve](scripts.md#curves) or [gradient](scene-format.md#particle-system) to open its
  editor. Drag a point or select one and edit the fields below the graph. Outside text inputs,
  `Delete` removes the selected key or stop while the editor is open. Press `Esc` or click
  outside to close it. Changes apply immediately.
- **Add Component** opens a list with a search field that has the focus. The built-in components
  are in group folders:
  - **Animation**: **Anim**
  - **Audio**: [**Audio Listener** and **Sound**](scene-format.md#sound)
  - **Physics**: [**Character Controller**, **Collider**, **Joint** and **Rigidbody**](physics.md)
  - **Rendering**: **Camera**, [**GSplat**](scene-format.md#gsplat), **Light**, **Mesh Renderer**,
    [**Particle System**](scene-format.md#particle-system) and [**Sprite**](scene-format.md#sprite)
  - **UI** includes [**Screen**, **Element**, **Button**, **Layout Group** and **Scroll View**](world-ui.md)

  Components that [packages](packages.md#component-types) add are in a folder with the title of their
  package, or in the one that the package names, which can be one of those above. A **Scripts** folder
  has the project's scripts in their folders. **Camera**, **Light**,
  **Sound**, **Audio Listener**, **Particle System**, **Sprite** and the **UI** components have
  the icons the [Hierarchy](#hierarchy) shows for objects with them, and the other built-in
  components and those of packages have the cube icon. Typing searches all folders, by the names of components and folders. A component is
  offered while at least one selected object does not have it, and a group only while it has a
  component to offer.

- The component menu, on **⋮** or a right-click on the header: **Copy Component**, **Paste
  Component Values** (onto a component of the same kind), **Paste Component As New**, **Move Up**,
  **Move Down** and **Remove Component**. The Transform stays first and cannot be removed.
  The menu of a script component starts with **Edit Script**, which opens its file in the code
  editor. Built-in components and missing scripts do not have it.
- Hovering the header of a component that a package adds shows what it is for and the title of the
  package. If the package is not in the project, not on this computer, turned off in the editor or
  needs a newer Easel, or if the file has a value of the wrong kind, the component is a
  **placeholder**: it has no checkbox and no fields, but says why, shows its saved values as JSON, and
  has the button **Open Package Manager**. Those values stay in the file
  [as they are](scene-format.md#components-of-packages-packagename). The fields are back as soon as the
  package is.
- Dragging a component header moves it among the others, or onto a row of the
  [Hierarchy](#hierarchy) to move or copy it to another object. Dragging a script from the Project
  panel between two components adds it there.
- Collapsing a component collapses it for all objects.
- On a prefab instance, a bar at the top names its prefab (clicking it shows the file in the
  Project panel) and has the **Overrides** button. Overrides are bold with a blue bar, and so are
  the titles of their components. Right-clicking a field or a title has **Apply to** the prefab
  and **Revert to Prefab**. If the prefab is missing, the bar says so and the values are kept.

For a file it shows: for a folder, its size and number of files; for a file, its type, size and
date; for a mesh, also its dimensions, the names of its material slots and the number of bones; for an
animation graph, its states and parameters; for a prefab, its objects and components; for a script,
its attributes, each with its type, then `required` if the attribute is [marked `@required`](scripts.md#required-attributes),
then its default value if it has one (`Entity, required` or `Number, required, 5`). A [material](assets.md#materials) also has fields for how it looks, a
[post-processing profile](post-processing.md) its effects, an image its
[texture settings](assets.md#texture-settings), and a `.ttf` font its [font settings](assets.md#font-settings). With several files of one of these kinds selected, a field
changes all of them. An animation clip has a [timeline for its events](#events-of-a-clip). Files and prefabs (not scenes, scripts or folders) also have **Tags**, edited
like those of objects and kept in `public/asset-tags.json`
([asset tags](projects.md#asset-tags)); with several selected, adding a tag adds it to all of them. A
tag is how a script finds assets, with `app.assets.findByTag('ui')`. All of these can be undone with
`Ctrl+Z`, and are only written when you save.

### Saving files

What you change of an asset stays in the editor until you save it, like changes of the scene. This
counts for materials, post-processing profiles, [animation graphs](#animation-graph-panel), sprites,
texture settings, font settings, events of clips, **Tags** and **Preload**. The Scene view shows the changes, and games
that you start with Play or on a phone have them too, so you can try something without keeping it.

- `Ctrl+S` or **File ▸ Save** saves all changed files, and the scene, or the prefab in
  [prefab mode](#prefab-mode). If the scene is new and still empty, it only saves the files.
- With files selected, the Inspector says **Saved** or **Unsaved changes** below their name. **Save**
  there saves only the selected files. **Revert** takes them back to what is saved, tags and
  settings included, and `Ctrl+Z` undoes that.
- A file with unsaved changes has a `*` after its name in the Project panel, and the project has one in
  the window title: `Main - My Game* - Easel`.
- Closing the window or opening another project asks first, and names the files. Opening another scene
  keeps the changes and does not ask about them, but clears the undo history; **Revert** still works.
- If another program changes the file of a material, profile, or the tags or settings of assets
  meanwhile, your unsaved values stay and the rest is taken from the file. Of an animation graph or
  sprite, your whole version stays. Saving replaces the file.
- [AI Code](claude-code.md#saving-and-undo) saves everything when it changes something.

These are written right away, as they are actions and not values to try out: creating, importing,
moving, renaming and deleting files, creating a prefab, applying overrides to one, and files that
[packages](editor-packages.md) write. [Game Settings](game-settings.md) has a **Save** button of its own.

### Asset previews

With one material, image, sprite, sound, prefab or animation clip selected in the Project panel, the Inspector shows
a preview of it above the **Type** row, below the name, **Save** and **Tags**:

| Selected                                                          | Preview                                        |
| ----------------------------------------------------------------- | ---------------------------------------------- |
| Material (`.material.json`)                                       | A sphere with the material, which turns        |
| Prefab (`.prefab.json`)                                           | Its meshes, which turn                         |
| Image (`.png`, `.jpg`, `.jpeg`, `.avif`, `.webp`, `.gif`, `.svg`) | The image, over grey squares where see-through |
| Other texture (`.hdr`, `.dds`, `.ktx`, `.ktx2`, `.basis`)         | The image; a cubemap on a sphere that turns    |
| Sprite or texture atlas (`.sprite.json`)                          | Its texture, with a blue box around each frame |
| Sound (`.aac`, `.flac`, `.m4a`, `.mp3`, `.ogg`, `.opus`, `.wav`)  | A player                                       |
| Animation clip (`.anim.glb`)                                      | A prefab in the pose of the shown frame        |

- **Turning:** hold the left mouse button on a 3D preview and drag. Dragging right or left goes
  around the object, up or down looks from below or above, up to 89°. The pointer is a hand over a
  preview that turns. It starts from the three-quarter view of the tiles, and starts from there again
  after something else was selected. The angle is written to no file.
- **Playback:** the player is a box with a bar across it to seek with (click or drag, or the arrow
  keys once it has focus). Below the bar are a **Play** / **Pause** button, the time as
  `0:03 / 1:20` (played / length, in whole seconds), a **Repeat** button, a **Mute** / **Unmute**
  button and a volume slider. **Repeat** is a toggle: while it is pressed (lit in the accent color)
  the sound starts again as soon as it ends, and it is off for each sound selected. It does not start
  by itself; **Play** after the end starts over when not repeating. It stops when something else is
  selected. The volume starts at full for each sound and is written to
  no file. For a format that the computer cannot decode, it says **Cannot play** and its controls
  are disabled.
- A prefab shows what its [tile](#project-panel) shows: its enabled Mesh Renderers with their
  transforms and material slots, or else the cubemap of a point light. With neither, such as a prefab
  of only sprites or UI, it says **Nothing to preview**, as does a file that cannot be loaded.
- An animation clip is shown on the first prefab, by path, with an [Anim](scene-format.md#anim)
  component that plays it, by itself or in its graph. If there is none, it is a prefab with an Anim
  component in the folder of the clip, where Easel puts the prefab of an imported model. Without that, the
  clip has no preview. The slider below it chooses the frame ([Events of a clip](#events-of-a-clip)).
- A `.ttf` font is shown with large letters and a text of several lines, drawn as in the game with its
  [settings](assets.md#font-settings).
- A preview follows changes to the material, the prefab, the texture and font settings and the files it uses.
- Not possible: zooming or panning a preview, or playing an animation clip in it. Meshes (`.mesh.glb` and
  built-in), models (`.glb`, `.gltf`), scenes, animation graphs, other fonts and folders have no preview here,
  and neither does a selection of several.

### Events of a clip

[Events](assets.md#events-in-clips) tell scripts about a moment in an animation clip, such as a footstep.
Select one `.anim.glb` file in the Project panel, and the Inspector shows them under **Events**:

- **The slider** goes from frame 0 to the last frame. Drag it, or use the arrow keys once it has focus, to go
  frame by frame. The text below it says `Frame 8 of 30 (0.267 s)`, and the preview above shows the pose. A
  clip does not say its frame rate, so Easel takes the first of 30, 24, 25, 60, 50 and 120 frames per
  second at which every key of the clip is on a frame, or 30. The tooltip of the text shows it.
- **Add Event** adds one at the shown frame. It gets the name of the event before it, or else of the first
  one, or `event` if there is none, and its name can be typed right away.
- **Markers** above the slider are the events. Click one to go to its frame, and drag it to move it to another
  frame. One drag is one undo step. The tooltip has the name and the frame.
- **The list** has the frame and the name of each event, in the order of their frames. Both can be changed; press
  `Enter` or leave the field to apply it. The minus button removes the event. A frame outside of the clip,
  and a name that events [cannot have](assets.md#events-in-clips), is refused with a message.

[Saving](#saving-files) writes the changes to `public/anim-events.json`, and `Ctrl+Z` undoes them. While a game runs with
Play in Editor, events cannot be changed, and a running game keeps those it started with. Events of
several clips cannot be edited together.

## Project panel

The files of the project. On the left, a tree of folders; on the right, what is in the open
folder, as tiles or a list.

- **Assets** is the project's `public/` folder, and its **scripts** folder is `src/scripts/`.
  Click **Packages** beside Search to open the [Package Manager](packages.md#registration-and-links).
  **Packages** lists the project's [linked packages](packages.md) by name. Changes to a
  shared file affect every project that uses the package. For the folder of a package, the
  Inspector shows its [title, image, description and version](packages.md#describing-a-package).
  Below a gap is **Built-in**, with the seven meshes, which can be used but not changed.
- Scenes, prefabs, materials, post-processing profiles, meshes, animation clips, animation graphs and
  sprites are listed without the end of their file name (`.scene.json`, `.prefab.json`,
  `.material.json`, `.postprocessing.json`, `.mesh.glb`, `.anim.glb`, `.animgraph.json`, `.sprite.json`). Renaming them keeps the extension. The tooltip shows the full path.
- Tiles and list rows preview images (`.png`, `.jpg`, `.jpeg`, `.avif`, `.webp`, `.gif`, `.svg`).
  Other textures (`.hdr`, `.dds`, `.ktx`, `.ktx2`, `.basis`) depend on PlayCanvas and device
  support. A texture containing a cubemap appears on a reflective sphere.
- Materials appear on spheres. Built-in meshes, `.mesh.glb` files, whole `.glb` and `.gltf`
  models and prefabs show a fixed three-quarter view under preview lights. A prefab shows its
  enabled Mesh Renderers with their transforms and material slots. Previews are static and
  run no project scripts or animations. A prefab without meshes keeps its icon unless it
  contains a point-light cubemap.
- A scene with a [skybox](scene-format.md#scene-settings) shows its six faces unfolded as a
  cross. Read the middle row as −X, +Z, +X, −Z with +Y above +Z and −Y below it. Without a
  complete `settings.skybox`, a scene or meshless prefab shows the first point light with six
  `cookieFaces`. All six must be square images of the same size. There is no separate cubemap file.
- Easel makes 192 × 192 previews as tiles come into view. It keeps up to 256 in memory per window
  and writes no preview files. Editing a material, prefab or texture setting refreshes affected
  previews. After saving a scene or returning to Easel from another app, a rescan checks file
  times and sizes, including referenced files such as texture maps and cubemap faces. Files that
  cannot be previewed keep their icons. PlayCanvas asset loads time out after 10 seconds each.
- The arrow of a folder shows or hides the folders in it. The border between the tree and the files
  can be dragged; double-clicking it resets it.
- The slider zooms the tiles; all the way to the left is a list. Hold `Ctrl` and scroll over the
  Project panel to move one zoom level per wheel step.
- **Search** finds names with all the words typed, in all folders and the built-in meshes. `Esc` or
  opening a folder ends it.
- The list next to Search (**Type**, `All types` at first) shows only one kind of file, from all
  folders, also without a word to search for: **Prefabs**, **Meshes** (built-in ones and
  `.mesh.glb`), **Sprites**, **Textures** (the images that the engine makes textures of), **Audio**
  (`.aac`, `.flac`, `.m4a`, `.mp3`, `.ogg`, `.opus`, `.wav`), **Materials**,
  **Post-Processing** (profiles), **Scripts**, **Scenes**, **Animations** (`.anim.glb` clips and animation graphs), **Models** (`.glb` and
  `.gltf` that are not meshes or clips), **Fonts** (`.otf`, `.ttf`, `.woff`, `.woff2`) and **Other
  files**. Folders are not listed while a type is chosen. With words typed too, a result has to
  match both. The breadcrumb reads `Search: N results`, and it says "Nothing of this type in the
  project" when there is nothing. Opening a folder, or `Esc` in the Search field with a word in
  it, sets the type back to `All types`. It is not remembered when the project is closed.
- Clicking selects, with `Ctrl`, `Shift`, boxes and `Ctrl+A` as in the Hierarchy. The Inspector
  shows the selected file or folder and clears the object selection in the Hierarchy and Scene
  view. Clicking an object in the Scene view or Hierarchy, or clicking empty space in the Scene
  view, clears the Project tile selection and its highlight. The Project panel stays in the open
  folder.
- Keys, while the panel is the one last clicked and no text field has the focus: `Enter` does what
  double-clicking the selected file or folder does; `←` `→` `↑` `↓` select the neighbouring tile
  (`↑` `↓` go to the tile above or below in the same column; `Shift` adds to the selection; with
  nothing selected the first key press selects the first, or for `←` `↑` the last, tile);
  `Backspace` opens the folder above and selects the one it came from. After clicking a folder in
  the tree, `↑` `↓` open the previous or next folder of the tree, `←` collapses the folder or else
  opens the one above, `→` expands it, and `Backspace` opens the one above.
- Double-clicking a folder opens it, a scene file (`*.scene.json`) opens it in the editor (after
  asking, if the open scene has unsaved changes), an animation graph (`*.animgraph.json`) opens
  [its panel](#animation-graph-panel), and a mesh adds it to the scene. A prefab opens in
  [prefab mode](#prefab-mode) on its own, without the scene; it is not placed by double-clicking:
  drag it into the scene, or use **Add to Scene**. A script, and
  any other file of code, markup, style, shader or data (`.vue`, `.json`, `.html`, `.css`, `.frag`…),
  opens in the [code editor](projects.md#code-editor): the whole project with that file shown, like
  **Open in Code Editor**. Selecting a material or a post-processing profile shows it in the Inspector. To add a script, open its
  folder first, select the objects, then right-click the script and choose **Add to Selected
  Objects**, or drag the script tile straight to the objects' Inspector.
- Right-click: **New Folder**, **New Script**, **New Scene**, **New Material**, **New Post-Processing
  Profile** and **New Animation Graph** on a folder, a file or empty space (in the scripts folder, which only holds code, just the
  first two, and none of them for **Built-in**). These **New** entries are at the top of the menu,
  each with the icon of what it makes, and a separator sets them apart from the other entries,
  which have no icons. The menu also has **Rename** (`F2`), **Delete** (`Delete`) and **Show
  in Explorer** on a file or folder; **Open** (folders, scenes, animation graphs and prefabs), **Add
  to Scene** (meshes, sprites and prefabs, **Add to Prefab** in prefab mode, which puts it inside the open
  prefab), **Add to Selected Objects** or **Create Variant**, depending on the file. On the prefab
  that is open in prefab mode, **Open** and **Add to Prefab** are greyed out.
- [**Delete**](#deleting-files) asks first and says what uses the files. Deleted files go to the
  Recycle Bin or Trash.
- **Copy** (`Ctrl+C`) remembers the selected files and folders within the open project. Open the
  destination folder and use `Ctrl+V`, or choose **Paste** from the right-click menu on a folder
  or on empty space in the open folder. In search results, right-click a folder to paste into it.
  **Duplicate** (`Ctrl+D`) writes a copy beside each selected entry. You can also find these
  commands in **Edit**. Use `Cmd` for these shortcuts on macOS.
- Copies keep the contents of folders and any asset tags, texture settings, font settings or animation
  events in `public/asset-tags.json`, `public/texture-settings.json`, `public/font-settings.json` and
  `public/anim-events.json`, with entries for the new paths.
  Names that are already taken get a number before the full extension, for example
  `public/models/Robot 1.mesh.glb`. A copy of `public/prefabs/Robot.prefab.json` gets its own
  prefab ID in `objects[0].id`, with child `parent` fields and component references to that
  root updated. References to other assets keep pointing to their original targets.
- Files stay within `public/` or within `src/scripts/`. A copied script keeps its code, so give
  it a unique registered script name before using it as a new script. **Assets**, the top-level
  **scripts** folder, and **Built-in** are fixed. The Project clipboard is scoped to the open
  project. To bring in files from the desktop, drag them in.
- **Open in Code Editor** on a file of code, markup, a style, a shader or data (scripts, `.vue`,
  `.json` including scenes and prefabs, `.html`, `.css`, `.glsl`, `.frag`…) opens it, with the
  project as the workspace, in Visual Studio Code or the editor the user chose
  ([how](projects.md#code-editor)). **Open Project in Code Editor** on a folder or empty space
  opens just the project. If the editor cannot be started, a message says which command failed.
- **New Script** opens the scripts folder, or the folder inside it that is open, and shows a new
  tile whose name is typed in place (`NewScript`, then `NewScript (1)`…). `Enter` writes the file
  from the [script template](scripts.md#creating-a-script) and selects it; `Esc` cancels. Opened
  anywhere else in Assets, it makes the script at the top of the scripts folder, because only code
  there is built. It is not offered for **Built-in**. Below it are the
  [templates of packages](packages.md#templates-for-scripts), such as **New Network Script**.
- **New Scene** writes an empty scene, `New Scene.scene.json` (then `New Scene (1)`…), in the open
  folder, or in the folder right-clicked, and its name is typed in place (the `.scene.json` stays).
  It does not open it and does not change the open scene: double-click it. Scenes made with
  **File ▸ New Scene** are not files until **Save** or **Save As…**; to have one in the Project
  panel, save it in `public/` or a folder in it.
- **New Material** writes a plain white [material](assets.md#materials), `New Material.material.json`,
  in the same way: its name is typed in place, and it is selected.
- **New Post-Processing Profile** writes a [profile](post-processing.md) with all effects off,
  `New Post-Processing Profile.postprocessing.json`, in the same way. Drag it onto **Post-Processing**
  of a camera in the Inspector.
- **New Animation Graph** writes an [animation graph](assets.md#animation-graphs) without states,
  `New Animation Graph.animgraph.json`, in the same way. Double-click it to edit it.
- Right-click one PNG, JPEG, WebP or AVIF and choose **Create Sprite**. Select several and
  right-click one for **Pack Texture Atlas**. Double-click the resulting sprite to edit
  frames, pivots, 9-slicing and animation order in the [Sprite Editor](assets.md#sprites-and-texture-atlases).
  Right-click a sprite for **Add to Scene** or **Add to Prefab**. A packed atlas also has **Use for
  Images in Scene** (or **in Prefab**), which makes Elements use
  [its pieces](assets.md#using-single-pieces-of-an-atlas) instead of the images packed in it.
- Dragging files and folders from the desktop onto a folder, or onto the files of the open one,
  copies them into the project and selects them. A `.glb` or `.gltf` becomes a folder with its
  meshes, materials, images, animation clips and a prefab ([how](assets.md#importing-files)).
  Nothing is replaced: a name that is taken gets a number. Files that cannot be used, such as
  `.fbx`, are named in a message. Files dropped anywhere else in the window do nothing.
- **Split Into Assets** in the right-click menu of a `.glb` or `.gltf` that is in the project already
  does the same with that one, in a folder next to it.
- Dragging files and folders onto a folder moves them. Nothing is ever replaced: if a name is
  taken, the files stay. Files cannot move between the scripts folder and the rest of Assets, and
  the scripts folder itself cannot be moved or renamed.

When an asset is moved or renamed, scenes and prefabs that use it are updated; code is not.

On Windows, a folder cannot be renamed or moved while another program, such as the code editor, has
one of the files in it open. Easel tries again for about a second, then copies the folder to its new
name and removes the old one. If something of the old folder cannot be removed because a program is
using it, a message says so and the rest of the old folder has to be deleted by hand.

### Deleting files

`Delete` in the Project panel, or **Delete** in its right-click menu, opens a question in the editor:
how many files go to the Recycle Bin or Trash, that Undo does not bring them back, **Cancel** and
a red **Move to Recycle Bin** (**Move to Trash**; focused, so `Enter` deletes). `Esc` cancels.

It also lists the files that use what is about to be deleted, or says **Nothing in the project uses
it.** (**them** for several items). The list is grouped under **Scenes**, **Prefabs**, **Materials**,
**Animation graphs**, **Sprites**, **Scripts and code**, **Game settings** and **Other files**, each
with its count, and scrolls when it is long. When several files are deleted, each entry says which of
them it uses. A file that is deleted along with them is not listed. Deleting is still possible while
something uses a file, and nothing is changed in the files that did.

What counts as a use:

- A scene, prefab, material, animation graph, sprite, post-processing profile or
  `public/game-settings.json` that names a file's path, such as `"textures/wood.png"`. The open
  scene and [changed files](#saving-files) count as they are on screen, saved or not.
- For a prefab: its instances and variants, which name the id of its root.
- For a script: the objects with its component (`script:name`), and code that imports the file.
- Code, markup, styles, shaders and data files in `src/`, `public/`, `server/` and `index.html` that
  have the path in quotes or `url(…)`: from the root of the game (`'textures/wood.png'`,
  `'/textures/wood.png'`) or relative to the file (`'./enemy'`).

Not found: a path that code puts together while the game runs (`` `levels/${n}.png` ``), a script
used by its name in other code, the files of linked packages, and code or data files over 1 MB.
`public/asset-tags.json`, `texture-settings.json`, `anim-events.json` and lightmaps do not count.
`public/font-settings.json` counts for the fonts that others [fall back to](assets.md#font-settings).

## Prefabs

- Dragging an object from the Hierarchy into a folder saves it with its children as
  `Name.prefab.json` there, and the object becomes an instance of it.
- Dragging an instance into a folder again asks: **Replace** (write the instance's changes into its
  prefab), **Create Variant** or **Create New Prefab**. Dropping an object onto a prefab file
  offers to replace that prefab with it.
- The **Prefab** menu of an instance in the Hierarchy: **Open Prefab** (the same as the **›** arrow
  of its row, see [Prefab mode](#prefab-mode)), **Show in Project**, **Select Root**, **Overrides**
  (each override, with **Apply** and **Revert**, and for all of them), **Unpack** (disconnect one
  level, so an instance of a variant becomes one of its base) and **Unpack Completely**.
- Changes made to a prefab from the scene (creating, replacing, applying overrides) are saved at
  once, without `Ctrl+S`, and other scenes with instances of them are updated. `Ctrl+Z` undoes such
  a change in the prefab's file too; undoing the creation of a prefab disconnects the object but
  leaves the file. Changes made in [prefab mode](#prefab-mode) are only saved with **Save**.

How all this is written is in [Scenes and prefabs](scene-format.md#prefabs).

### Prefab mode

Prefab mode edits one prefab on its own, as if it were the only thing in the scene. Open it:

- by double-clicking a prefab in the Project panel, or **Open** in its right-click menu. The Scene
  view then shows only the prefab, lit by a light of the editor from above, with the ambient light,
  fog and sky of a new scene;
- by clicking the blue **›** at the end of an instance's row in the Hierarchy, or **Prefab ▸ Open
  Prefab** in its right-click menu. The prefab is drawn where that instance is, and the rest of the
  scene around it, see-through and grey, its UI only see-through. That scene cannot be clicked or selected;
  its lights and sky still light the prefab, and the instance itself is not drawn.

A UI prefab whose root is an [Element](world-ui.md#element), such as a button, needs no Screen of its own.
It is shown as large as it is in the Screen or the Element that the instance is in, or in one of 1280 by 720
if it was opened from the Project panel. Its anchors count from there.

What prefab mode shows and does:

- The objects are the prefab's own, with the values of its file: overrides of the instance it was
  opened from are not shown (an instance with a `speed` of `5` over the prefab's `3` shows `3`).
  The Hierarchy lists only the prefab's objects. Its top row is a back arrow, the prefab icon and
  the prefab's name, with `*` while there are unsaved changes. The Inspector shows the prefab's
  objects.
- The Scene view has a 2-pixel blue frame. The bar above it starts with a back button with the
  scene's name, `›`, the prefab's icon and name (`*` when changed), a **Show Scene** checkbox and
  **Save** (greyed out without changes). **Show Scene** is only there when the prefab was opened
  from an instance: unticking it hides the grey scene, ticking it shows it again. The choice is kept
  for the next prefab opened from an instance until the editor is closed. The camera frames the
  prefab when prefab mode opens and goes back to where it was in the scene when it is left.
- Everything is edited as in a scene: create, delete, duplicate, paste, move, add components, drag
  in meshes, sprites and prefabs. The prefab keeps one root: new, pasted and dropped objects at the top go
  inside the root, and the root cannot be deleted, duplicated, moved under something or renamed (it
  is named after the file). Its position is written as `[0, 0, 0]` and its **Enabled** is not
  written: those belong to each instance. Rotation and scale of the root are saved.
- **Save** in the bar, **File ▸ Save** or `Ctrl+S` saves the prefab, to its `*.prefab.json`, and
  [changed files](#saving-files) such as materials;
  the scene is not saved. Instances in the open scene are brought up to date at once, keeping their
  overrides, and the scene then counts as changed (`*`), because its file has copies of the prefab.
  Other scenes and prefabs with instances are updated on disk, as for any prefab change.
- Undo and redo have their own history in prefab mode. `Ctrl+Z` only takes back what was done in
  prefab mode, and it is not about the scene. After leaving prefab mode, `Ctrl+Z` goes on with the
  scene's edits from before; saving the prefab cannot be undone there. For example: move an
  instance in the scene, open its prefab, change it and save, go back, and `Ctrl+Z` moves the
  instance back while the prefab keeps its change. The history of a prefab is dropped when it is left,
  also for another prefab.
- Prefabs can be opened one from another: with an instance's **›** arrow inside the open prefab
  (the root of a variant has one for its base), or from the Project panel. The back arrow in the
  Hierarchy and the button in the bar go back one step, the way you came in: after opening variant
  `C`, then from it variant `B`, then prefab `A`, back goes to `B`, then to `C`, then to the scene.
  The button in the bar shows the name of where it goes. A prefab you go back to is opened afresh
  from its file: its root is selected and its undo history is empty. One that was opened from an
  instance has the grey scene around it again. A prefab that was deleted meanwhile is skipped.
  **New Scene** and opening a scene leave all of them at once.
- Go back by clicking the back arrow in the Hierarchy or in the bar. If the prefab has unsaved
  changes, a dialog asks "Save changes to _Name_?" with **Save**, **Don't Save** and
  **Cancel** (**Cancel**, the **X** and `Esc` stay in the prefab). The same dialog comes first when another prefab is
  opened, and for **New Scene**, **Open Scene…** and opening a scene from the Project panel; those
  then ask about the scene's own unsaved changes as usual. Opening the prefab that is open already
  does nothing.
- The window title is `Prefab* - Scene - Project - Easel`. Closing the window, or opening another
  project, with unsaved changes in the prefab, the scene or a file asks "There are unsaved changes." with
  **Discard Changes** and **Cancel**.
- **Play** plays the open scene with the prefab as it was last saved.

Not possible in prefab mode:

- **File ▸ Save As…** (`Ctrl+Shift+S`) only shows "Leave prefab mode to save the scene under
  another name." **File ▸ Scene Settings…** only shows
  "Leave prefab mode to change the scene settings.", as a prefab has none.
- **Apply** of an override of an instance inside the prefab, and **Replace** of another prefab,
  say "Changes cannot be applied to another prefab in prefab mode. Open that prefab to change it."
  Making the open root into a new prefab or variant says "_Name_ is the prefab that is open. Select
  an object inside it." A prefab cannot be put inside itself, also not through a prefab that
  contains it: a notification says so.
- Only one prefab is open at a time. Opening another one from it leaves the one that is open,
  after asking about its changes, and shows the other on its own, without a grey scene.
- If the file of the open prefab is changed by another program, the open prefab takes over what is new
  and keeps its unsaved changes; where both changed the same value, the unsaved one stays. Its undo
  history starts again.
- If the file of the open prefab is deleted, it closes as by going back, and its unsaved changes are
  lost, with a notification. If it is renamed or moved, it stays open under the new name.
- Prefab mode is not remembered: the camera and the collapsed rows of the scene are restored when it
  is left, and the project always opens with the scene, except to
  [recover unsaved changes](#recovering-unsaved-changes) of a prefab.

## Animation Graph panel

Double-click a `.animgraph.json` file in Project or click **Edit Graph** below the **Graph** field
of an [Anim component](scene-format.md#anim). **Animation Graph** opens as the active tab on the
Scene bar, or on the first remaining bar if Scene is closed. Click **Scene** to switch back.
Drag the graph tab to [move or split it](#arranging-the-panels), for example to see the graph
and Scene side by side. Opening another graph uses the same tab wherever you moved it.

Close the tab with **×**, `Esc` while the panel has focus, or **Close Tab** on its right-click
menu. **Add Tab ▸ Animation Graph** brings back the last graph during this session. Easel saves
the tab position as `animGraph` in `easel.layout`. The file choice lasts only for this project
session. A restored tab prompts you to open a graph, as does a tab whose file was moved or
deleted. Moving the tab changes no project files.

Edits stay in the editor until you [save](#saving-files) with `Ctrl+S`, and `Ctrl+Z` undoes them. The
name of the [graph file](assets.md#animation-graphs) at the top has a `*` until then. Closing the tab with
unsaved edits asks **Save the changes to _path_?**: **Save changes** saves the graph, **Discard** goes
back to what is saved, and **Keep editing** or Esc leaves the tab open.

In the middle are the states of the chosen layer as boxes, each with its name and clip. The one the graph starts with is
orange, the turquoise **Any State** stands for all states, and a clip that the project does not have
is called **Missing** in red. An arrow is a transition.

- Adding a state: **Add State** at the top, or right-click the empty space for **Add State** and
  **Add State With Clip ▸** one of the project's clips. The first state is the one to start with.
- Moving it: drag the box. It lands on a grid of 10 units.
- Making a transition: drag the dot at the right edge of a box onto another box, or right-click the
  box for **Make Transition ▸** the other state. The new one is blended in 0.2 seconds and has no
  conditions yet, so it is taken at once until it gets one. A state cannot have a transition to itself.
- Selecting: click a box or an arrow. `Delete` removes it; a state takes its transitions with it.
- Right-click a state for **Start With This State**, **Rename** and **Delete** as well.
- Moving the view: drag the empty space, or anything with the middle mouse button. The mouse wheel
  zooms, from 25% to 200%. **Show All** (`F`) shows the whole graph.

**Layers** and **Parameters** stay to the left of the graph and **Selection** stays to the right, even
in a narrow dock. Drag the divider next to either panel to change its width. **Parameters** starts at
28% of the dock width, up to 280 pixels, and **Selection** starts at 30%, up to 320 pixels. Each
panel is limited to 40% of the dock width, with a minimum of 96 pixels or 25% of the dock width,
whichever is smaller. Scroll within a panel when its fields do not fit. The widths last for the
editor session and are kept in memory.

Scripts set **Parameters**. Each has a name, a type (Boolean, Number, Integer or Trigger) and
the value it starts with. **Add Parameter** asks for the type, then the name. Conditions follow
when a parameter is renamed. When its type changes, they become `== true`, or `> 0` for numbers,
and removing it removes them. Blend trees follow a new name too, and have **None** in its place when it
is removed or is not a number any more.

**Layers** lists **Base**, whose states a graph always has, and the [layers](assets.md#layers) that play
on top of it, each with what it moves, such as `Arms Spine, additive, 50%`. Click one to see its states in
the middle and its fields on the right. The title then says which one it is, such as `Robot ▸ Arms`.
**Add Layer** makes one, with a state **Nothing** that lets the layers before it through, and asks for its
name.

**Selection** shows the fields for the selected item.

- Nothing, in a layer other than Base: the **Name** of the layer; its **Weight**, from 0 to 1;
  **Blending**, which is **Override** or **Additive**; and **Only Move**, the objects that it moves with
  everything in them. **Add Object** lists the objects of the models that use the graph, or that play one
  of its clips, in prefabs and the open scene. Names can also be typed, and one that no model has is red.
  **Move Up** and **Move Down** change which layers it plays on top of, and **Remove Layer** removes it
  with its states.
- A state: **Name**, **Plays**, **Clip**, **Speed**, **Loop**, **Start With This State**, and its
  **Transitions** in the order in which they are considered, each with when it is taken, such as
  `→ Walk if moving == true`. Clicking one selects it, the arrow next to it moves it up, and **Add
  Transition** makes one.
- A state with **Blend Tree** chosen for **Plays**, instead of **One Clip**, plays a
  [mix of clips](assets.md#blend-trees). It has **X Parameter** and **Y Parameter** (Number and Integer
  parameters, or **None**) and **Clips**, each with a file, the **X** and **Y** at which only that clip
  plays, and a **Speed**. **Y** is only there with a **Y Parameter**. **Add Clip** adds one with an X that
  is 1 more than the largest. The clip of the state becomes the first of the mix, and the first one is
  kept when **One Clip** is chosen again. The box of the state says `Blend of 3 clips`.
- **Any State**: just its transitions, which are considered after those of the state that plays.
- A transition: **Duration** of the blend in seconds; **Wait for Clip**, which shows **Exit Time** (1
  is the end of the clip, 0.5 its middle); and **Conditions**, each with a parameter, a comparison and
  a value, or just a trigger. All of them have to be met. **Add Condition** needs a parameter first.

A name that another state of the layer, another layer or another parameter has, or that a state
[cannot have](assets.md#animation-graphs), is refused with a message.

| Action in this panel    | Keys                                  |
| ----------------------- | ------------------------------------- |
| Delete what is selected | `Delete`                              |
| Rename the state        | `F2`, or double-click it              |
| Show the whole graph    | `F`                                   |
| Undo / Redo             | `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` |
| Close                   | `Esc`                                 |

These shortcuts apply while the graph panel has focus. Click another panel to use its shortcuts.
`Shift+Space` over the graph fills the window as for other panels; `Esc` then ends that first,
and the next one closes the graph. File commands and `Ctrl+P`
still work. Graph playback is only available in the game. Selecting or copying several states
and dragging clips into the graph are unsupported.

## Menus

| Menu       | Items                                                                                                                                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| File       | New Scene (`Ctrl+N`), Open Scene… (`Ctrl+O`), Save (`Ctrl+S`), Save As… (`Ctrl+Shift+S`), New Project…, Open Project…, All Projects…, Package Manager…, [Game Settings…](game-settings.md), [Scene Settings…](scene-format.md#scene-settings), Build Game… (`Ctrl+Shift+B`), Settings… (`Ctrl+,`)                  |
| Edit       | Undo, Redo, Cut, Copy, Paste, Select All, Duplicate, Delete, Toggle Global Space, Frame Selected, Play in New Window, Play in Editor                                                                                                                                                                               |
| GameObject | Create Empty, 3D Object ▸ the seven meshes, Transform ▸ the [Transform actions](#transform-actions)                                                                                                                                                                                                                |
| View       | [Find Action…](#finding-actions) (`Ctrl+T`), Reload (`Ctrl+R`), Toggle Developer Tools, Actual Size, Zoom In, Zoom Out, Toggle Full Screen, [Version Control](version-control.md) (`Ctrl+Shift+G`), [AI Code](claude-code.md) (`Ctrl+Shift+L`), [Console](#status-line-and-console) (`Ctrl+Shift+C`), Reset Layout |

If linked packages [add commands](editor-packages.md#commands), there is a fifth menu, **Packages**,
with a menu for each of these packages. Some of their commands can be in the **File** menu, below
**Package Manager…**, in the **+** menu of the [Hierarchy](#hierarchy), or as a button beside **Play**.

### Finding actions

**View ▸ Find Action…** (`Ctrl+T`, `Cmd+T` on macOS) opens a search field at the top of the window,
with a list of everything that can be done now. It works while typing in a field too, but not over
an open dialog. Type what to do, choose with the arrow keys or `Page Up` and `Page Down`, and press
`Enter`, or click a row. `Esc`, `Ctrl+T` again or a click elsewhere closes it and changes nothing.

Each row has the name of the action, where it is (`GameObject › Light`), a check mark if it is on,
and its shortcut. The list has:

- every item of the menus, also those that [packages](editor-packages.md#commands) add
- what can be created, and the menus of the selected objects, of their components (**Remove
  Component** of `Inspector › Camera`), and of the selected files or the open folder
- every component and script that **Add Component** offers, if objects are selected
- **New Folder**, **New Script**, **New Scene**, **New Material**, **New Post-Processing Profile** and
  **New Animation Graph**, which go to the top of Assets if the open folder cannot have them
- every panel, to show it
- the buttons and checkboxes of the toolbar and of the panels that are shown, also those in their
  popups, such as the snap modes, the draw modes and each kind of gizmo

Words can be in any order, cut short (`new mat`), have a typo (`duplciate`), or be from where the
action is (`remove camera`) or from the tooltip of a button. The first letters work too (`np` for New
Project…), and so do some other words, such as `preferences` for Settings…, `run` for Play and
`export` for Build Game…. Without a search, the last 8 actions that were used come first; they are
remembered for all projects in local storage under `easel.actions.recent`. What cannot be done now
is grey.

It does not find objects, files, commits or chats, buttons inside dialogs such as Game Settings,
buttons of panels that are closed or behind another tab, or number and text fields. Requests of an
AI in [AI Code](claude-code.md) are only answered in its panel. The list of projects has no such
search.

A new scene is empty and named **Untitled** until it is saved. **New Scene** and opening another scene
with unsaved changes ask "Save changes to _scene_?": **Save** saves the scene first (a new one asks for a file),
**Don't Save** drops the changes, and **Cancel**, the **X** or `Esc` keeps the scene open, as does a save
that fails or gets no file. Opening another project or closing the window with unsaved changes asks
whether to discard them, in a message of the system without a button to save. This includes [changed files](#saving-files) such as materials, and the question names them.

### Recovering unsaved changes

While the open scene, the prefab open in [prefab mode](#prefab-mode) or [another file](#saving-files),
such as a material, has unsaved changes, Easel
keeps a copy of it by itself, in case Easel or the computer crashes. Only **Save** changes the
files of the project.

- If there is a copy when the project opens, or after **View ▸ Reload**, a dialog says "Easel closed
  before all changes were saved." It names the scene, the prefab and the other files, says when the copy
  was made, and whether the file of the scene or prefab was changed after that.
- **Restore**, or closing the dialog, shows them as they were, with `*` in the window title. The scene
  can be saved from there, or opened again to go back to its file. The prefab opens in prefab mode, with
  the grey scene around it if it had one. A scene that was never saved is restored too. Other files are
  unsaved again, with `*` in the Project panel.
- **Discard Changes** deletes the copies and opens the scene from its file.
- A copy is written about 5 seconds after a change, and not during a drag, so the last seconds before a
  crash can be missing. Scenes above a few megabytes wait longer: a second more for each million
  characters. The work is done in short pieces while the editor is idle. Materials and other files wait
  about 1 second.
- Saving, undoing everything, or choosing **Discard Changes** in another dialog deletes the copy.
- If the editor does not respond, closing its window says so and offers **Close** and **Cancel**.
  **Close** keeps the copy for the next time.
- If the project cannot be written to, a notification says that changes are not kept.

The undo history is not restored, nor are changes made to a game in
[Play in Editor](#play-in-editor). If the prefab or a changed
file was deleted meanwhile, its changes cannot be restored, and a notification says so. There is no
setting for this, and there are no older copies to choose from.

The copies are `.easel/recovery/scene.recovery`, `prefab.recovery` and `assets.recovery`, next to a
`.gitignore` that keeps
them out of version control. The first line of each is JSON about it: `version` (`1`), `name`, `path`,
`prefab` and `instance` (ids, or `null`). The rest is in the [format of a scene](scene-format.md),
without `scripts`, also for a prefab. In `assets.recovery` it is a list of files, each with its `path`
below `public/` and its `contents`. Easel writes and deletes them, so do not edit them.

## Shortcuts

| Action                       | Keys                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------- |
| Find any action              | `Ctrl+T` ([what it finds](#finding-actions))                                      |
| Move / Rotate / Scale tool   | `W` / `E` / `R`                                                                   |
| Global / last other space    | `X`                                                                               |
| Snap a gizmo drag            | Hold `Ctrl` while dragging                                                        |
| Vertex snapping              | Hold `V`, drag from a vertex onto another                                         |
| Sidebar of the Scene view    | `N`, if [packages](#sidebar-and-tools-of-packages) add sections to it             |
| Frame selection              | `F`, or double-click in the Hierarchy                                             |
| Radial menu of the selection | `Shift+S` ([actions](#transform-actions))                                         |
| Rename                       | `F2`                                                                              |
| Duplicate / Delete           | `Ctrl+D` / `Delete`                                                               |
| Copy / Cut / Paste           | `Ctrl+C` / `Ctrl+X` / `Ctrl+V`; children come along                               |
| Select all                   | `Ctrl+A`, in the panel clicked last                                               |
| Undo / Redo                  | `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z`                                             |
| Deselect                     | `Esc`; during a box selection it restores the old one                             |
| New / Open / Save / Save As  | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S`                                   |
| Play in a new window         | `Ctrl+P`                                                                          |
| Start / stop Play in Editor  | `Ctrl+Shift+P` (`Cmd+Shift+P` on macOS), also in the game                         |
| Build Game                   | `Ctrl+Shift+B` (`Cmd+Shift+B` on macOS)                                           |
| Version Control panel        | `Ctrl+Shift+G` (`Cmd+Shift+G` on macOS)                                           |
| AI Code panel                | `Ctrl+Shift+L` (`Cmd+Shift+L` on macOS)                                           |
| Console panel                | `Ctrl+Shift+C` (`Cmd+Shift+C` on macOS)                                           |
| Fill the window with a panel | `Shift+Space`, also in the game unless it locked the mouse; again or `Esc` to end |
| Settings                     | `Ctrl+,` (`Cmd+,` on macOS)                                                       |
| Reload, and reset the window | `Ctrl+R` (`Cmd+R` on macOS); in a Play window it only resets the window           |

Packages can add shortcuts for their tools and commands, but not replace any of these.

In the Project panel, Copy, Paste, Duplicate, Delete, Rename and Select All act on files and folders.
Cut is available in the Hierarchy and Scene view, where these commands act on objects. The
[Animation Graph panel](#animation-graph-panel) has its own shortcuts, and in
[Version Control](version-control.md#opening-the-panel) and [AI Code](claude-code.md#the-panel)
they never act on objects. Undo and Redo
cover scene edits, component values, materials, post-processing profiles, animation graphs, sprites, the
[events of clips](#events-of-a-clip), and the tags, texture settings, font settings and **Preload** of assets. Opening another scene clears
that history, and so does a change made by
[AI Code](claude-code.md#saving-and-undo), which also saves. In
[prefab mode](#prefab-mode), Undo and Redo use the prefab's own history and
`Ctrl+S` saves the prefab and [changed files](#saving-files), not the scene.

## Settings

**File ▸ Settings…** (`Ctrl+,`) in the editor, or **Settings…** in the list of projects, opens a
small window titled **Settings** above the window it was opened from. There is one at a time;
opening it again brings it to the front. Every change is saved as soon as it is made, so there is
no OK or Cancel button: close the window, or press `Esc`. It reads the files again each time it
gets the focus, and closes when another project is opened or the editor goes back to the list of
projects.

The settings are in tabs, listed on the left, and one tab is shown at a time. Click a tab, or with
a tab focused use the up and down arrow keys, `Home` and `End`. The window opens on **Code Editor**.

```
┌ Settings ─────────────────────────────────────────────────────┐
│ Code Editor │ Code Editor                                     │
│ Scene View  │ Opens scripts and other code files of every     │
│ Display     │ project. Saved for you only.                    │
│ Project     │ Editor  [Visual Studio Code                  ▾] │
│             │         ✓ Starts code: C:\…\bin\code.cmd        │
└───────────────────────────────────────────────────────────────┘
```

**Code Editor** tab, for all projects and only for this user (saved in `preferences.json`, see
[Code editor](projects.md#code-editor)):

- **Editor** lists Visual Studio Code, Visual Studio Code Insiders, VSCodium, Cursor, Windsurf, Zed,
  Sublime Text, WebStorm and **Other program…**. Choosing one saves it.
- **Other program…** shows a **Program** field and a **Browse…** button. Type a command (such as
  `nvim-qt`) or the full path of a program and press `Enter` or leave the field to save it, or pick
  the program with **Browse…** (on Windows it offers `.exe`, `.cmd` and `.bat` files). Until a
  program is given, the editor chosen before stays in use.
- The line below says what is started and where it was found on the `PATH` (with a green check),
  or in red that the command was not found or the path does not exist. Easel still saves the
  choice; it only fails when a file is opened.

**Scene View** tab, for all projects and only for this user (saved in `preferences.json`, see
[Scene view controls](projects.md#scene-view-controls)):

- **Look sensitivity** is a slider from `0.10×` to `3.00×` in steps of `0.05`, default `1.00×`,
  with its value beside it. It sets how far the Scene view camera turns for a move of the mouse,
  when looking around or orbiting with the right button, with `Alt` + left drag, and by dragging
  the [view gizmo](#view-gizmo). At `1×` the camera turns `0.3` degrees per pixel. It is saved when
  the slider is let go, and the editor uses it as soon as its window has the focus again. It does
  not change panning, the wheel, the fly speed or anything in the game.
- **Draw less while you use another window** is a checkbox, on by default. The Scene view then draws
  about 4 times per second [while another window is used](#while-you-use-another-window). Turned
  off, it draws every frame as long as it can be seen. The editor uses a change as soon as its window
  has the focus again.

The **Display** tab controls where windows open for all projects on this computer.

- **Monitor** lists **Automatic** (the default) and the connected displays in desktop order,
  left to right, then top to bottom. Each shows its list number, name if available and resolution.
  The primary monitor is marked **(primary)**. The list refreshes when Settings regains focus.
- **Automatic** lets the system place the project list and Settings. The editor and Play each
  remember their own positions. Pick a monitor to open all four kinds of window there. The project
  list and Settings open centered. The editor and Play keep their saved positions if they fit.
  Otherwise they open centered and shrink to fit. They keep their maximized or full screen state.
- The change applies to new windows. Moving a window does not change the choice. **Play in Editor**
  stays inside the editor. The choice has no effect on a built game.
- If **Saved monitor (disconnected)** appears, new windows use the primary monitor until the saved
  display returns. Easel saves its numeric display ID as `monitorId` in
  [`preferences.json`](projects.md#code-editor), for example `{ "monitorId": 4321 }`. This ID is
  independent of the list number. If the system assigns a new ID, choose the monitor again.
  **Automatic** removes the field.

**Project** tab, only there when a project is open. Its heading is **Project: _name_**, and its
settings are saved in `.easel/project.json`, shared with everyone on the project (see
[Settings in `.easel/`](projects.md#settings-in-easel)):

- **Start scene** lists **Default (public/scenes/Main.scene.json)** and every `*.scene.json` of the
  project by its path in the project. It is the scene that opens for someone who has not opened the
  project before; after that, each person gets the scene they had open last. A `startScene` that
  is not a file of the project any more is shown with **(not found)** after it.

If a change cannot be saved, the window says why in red at the bottom.

What `.easel/user.json` holds (tools, snapping, Scene view options, the Project panel and how each
scene was left) is not in Settings: those are changed where they are used, in the
Scene view and the panels.

## Notifications

Messages such as problems in scripts or files that could not be moved appear in the bottom-right
corner for about nine seconds. They stay while the mouse is over them, and a click closes one.
Problems of the project stay listed in the [Console](#status-line-and-console).

## Play

Choose **1 instance** (the default) or **2 instances** with the arrow (**▾**) joined to **Play**
as one element. The arrow opens a menu below it with both choices, the current one highlighted, and
below a line **Pause while editing**, with a check mark while it is on. Below that are settings of
[packages](editor-packages.md#commands), such as **Start Server with Play** of
[Multiplayer](packages.md#multiplayer) in a project with a server;
`Up`, `Down`, `Home` and `End` move in the menu and `Escape` closes it. The arrow shows no text;
hover it to see the chosen count.
Click **Play**, press `Ctrl+P` or choose **Edit ▸ Play in New Window**. Each launch opens one
window. With two instances, independent copies of the current scene start side by side at equal
widths. Drag the 6-pixel vertical divider to give either game between 10% and 90% of the space
left after the divider. The window keeps that proportion when you resize it or toggle full screen
with `F11`. Dragging to within 12 pixels of the middle makes the two even. Right-click the divider,
or click the right button while dragging it with the left one, to make them even at once; this ends
the drag, and the even split is saved like any other.

The split is remembered for you and the project, as `playSplit` in
[`.easel/user.json`](projects.md#settings-in-easel): the share of the left game, from `0.1` to `0.9`,
default `0.5`. The next window with two instances starts with the split you set last. Windows that
are open already keep their own.

By default Play remembers its position, size and maximized or full screen state like the
[editor window](#the-editor-window). This is under `play` in `windows.json`, the same for all projects
and for one or two instances. While another Play window is open, the new one opens a little below and to the
right of it in the same size if that fits on the chosen monitor. The full screen that a game asks for
itself (`requestFullscreen`) is not remembered. `Ctrl+R` (`Cmd+R` on macOS) in a Play window centers it
on the monitor chosen in [Settings ▸ Display](#settings) or the primary monitor with **Automatic**.
The game keeps running at 1280 × 720 or what fits. `F5` starts it over. While the game has locked the
mouse, `Ctrl+R` goes to the game. Press `Esc` first to free the mouse.

The choice affects future launches. The count is remembered for you and the project, as
`playInstances` (`1` or `2`, default `1`) in [`.easel/user.json`](projects.md#settings-in-easel),
so reopening the project chooses the one you used last.

Changes to the scene, to materials and to post-processing profiles appear in open Play windows at
once, without a restart. With
**Pause while editing** (on by default) the games wait from the first edit until you click one of
them, so nothing falls while you build. See
[Editing while the game runs](projects.md#editing-while-the-game-runs).

Click either game before pressing `F12` to inspect just that instance, or right-click inside it
and choose **Inspect**. For player profiles, keys and consoles see
[Play in the editor](projects.md#play-in-the-editor).

### Play in Editor

**Play in Editor** runs one game in the **Game** tab of the editor window instead of in a window of its
own. Its three joined buttons are right of Play:

- The **framed triangle** starts the game with the open scene, unsaved changes included, and brings the
  Game tab to the front. While the game runs, the button is orange, and a click on it stops the game. So
  does `Ctrl+Shift+P` (`Cmd+Shift+P` on macOS) or **Edit ▸ Play in Editor**, which start it too.
- **Pause** holds the game and is orange meanwhile. Click it again to go on. The game is still drawn, and
  [what stops](projects.md#editing-while-the-game-runs) is the same as in a Play window that waits.
- **Step** runs a single frame of 1/60 second of a game that is paused. If it is not, it pauses it.

There is one such game at most. It can run next to Play windows, which stay as they are, and counts as a
player like theirs: it gets the [lowest free number](projects.md#play-in-the-editor) and the saved data
of that player.

**Orange means that a game runs in the editor.** The Game tab is orange, also while another tab is in front
of it, and the game has a dark orange border. After Stop, the
tab that the Game tab covered comes back.

- **Scene view, Hierarchy and Inspector** show the [running game](#objects-of-the-running-game) itself, not a
  copy. What you change there is gone after Stop. Use [**Play**](#play) to see edits of the scene in a running
  game.
- **Scene and Game at once.** The Game tab opens in the same place as the Scene. Drag its tab beside the Scene
  to see both. With both in view, each frame is drawn twice, which costs a big scene some frame rate.
- **Scripts.** Saving a script starts the game over, with the scene as it was at the first start. A paused
  game stays paused.
- **Keys.** The game has the keys from the start and after a click in it, and all of them then, also
  `Ctrl+S`. Only two go to the editor instead: `Ctrl+Shift+P`, which stops the game, and `Shift`+`Space`,
  which [fills the window](#panels). While the game has locked the mouse (`requestPointerLock`), `Shift`+`Space`
  goes to the game too, so running with `Shift` and jumping with `Space` works there. In a game that does not
  lock the mouse, do not use `Space` with `Shift` held for anything: it fills the window instead. The
  [keys of a Play window](projects.md#play-in-the-editor), `F5`, `F11`, `F12` and the tilde key, work too.
  After a click anywhere else, the editor has the keys. `Esc` frees a locked mouse.
- **Size.** The game is as large as its tab. Drag the tab to another place at any time; the game goes on.
  `Shift`+`Space` with the mouse over the game fills the window with it below the toolbar, also while the game
  has the keys, and the game keeps them. The same keys bring the other panels back; `Space` without `Shift`
  held before it always goes to the game. While the mouse is locked, press `Esc` first to free it. Pressed in the
  game with the mouse over another panel, `Shift`+`Space` fills the window with that one, and the editor has the
  keys then; with the mouse over no panel, such as over the toolbar, the game fills it.
  `Esc` goes to the game while it has the keys, so it does not end this; after a click on an empty part of the
  toolbar it does. A game that asks for the full screen gets it, as in a Play window, and `Esc` leaves it.
- **Behind another tab**, and while another window covers Easel, the game goes on at full speed.
- **Problems.** The game has a process of its own. One that does not respond can be stopped like any other.
  After a crash, the tab says **The game crashed.** with a **Restart** button.
- Closing the Game tab, or opening another scene, prefab or project, stops the game first. Easel then asks
  about unsaved changes as usual.
- [Static objects](scene-format.md#static-objects) are not merged, so big scenes can run slower than in Play
  windows and the finished game.

The Game tab is closed at first. It opens with the first start in the same place as the Scene, or with
**Add Tab ▸ Game** from the right-click menu of a tab bar, and stays where you put it. Not possible: two
players in the tab, and a fixed size or aspect ratio other than what [Game Settings](game-settings.md) give.

#### The Game tab without a game

While no game runs, the Game tab shows a still picture of what the cameras of the open scene see, as the game
shows it when it starts, unsaved changes included. Nothing has to be selected.

- **Cameras.** All enabled [Camera](scene-format.md#camera) components on enabled objects draw, the lowest
  `priority` first, each in its `rect`. One with `clearColorBuffer` off is put over the pictures before it, so
  split screens, minimaps and overlay cameras look as they are set up. [Overlay UI](world-ui.md#overlay) is
  over all of them, and is shown on black if there is no camera.
- **Shape.** As **Fill mode** says: `fill-window` fills the tab, `keep-aspect` fits the `width` and `height`
  inside it between black bars, and `none` is `width` by `height` pixels, made smaller if the tab is. With
  **Resolution** `fixed` it is drawn with that many pixels and stretched. Its longest side is never drawn with
  more than 2560 pixels.
- **Content** is that of the [camera preview](#camera-preview): materials, shadows, environment,
  post-processing and particle systems with **Autoplay**, also objects hidden with their eye, but no disabled
  ones, grid, gizmos, icons or outlines. It is drawn again after the scene, the selection or the project's
  files change.
- **It is not a running game.** Scripts, physics and animations do not run, so a camera that a script moves is
  where the scene has it, and what a script creates, also a camera, is not there. Cameras drawn over others do
  not use their depth, so `clearDepthBuffer` off does not hide anything behind what was drawn before.

Instead of a picture the tab says why there is none:

| Text                                                | When                                         |
| --------------------------------------------------- | -------------------------------------------- |
| **There is no camera in this scene.**               | No object has a Camera component             |
| **All cameras in this scene are disabled.**         | Every camera, or its object, is switched off |
| **Leave prefab mode to see what the cameras show.** | A prefab is open                             |

If the Scene view could not start, the tab only says that Play in Editor runs the game there.

#### Objects of the running game

While a game runs with Play in Editor, the Scene view, the Hierarchy and the Inspector show
that game: all its objects, also those that scripts added, and what they are now. The top row of the
Hierarchy is the name of the scene with **(playing)**. Values follow the game up to 10 times a second, less often
if the game or the editor has much to do. The Scene view shows every frame.

- **Changes** go to the running game at once, also while it is paused: values, names, tags, components,
  scripts and their attributes, and adding, duplicating, moving and deleting objects. Undo and Redo work for
  them. A script that sets a value every frame overwrites what you typed.
- **The Scene view** works as for the scene: fly around, click objects or drag a frame around them, move, rotate
  and scale them with the handles, frame them with `F`, use the right-click menu, and drop meshes and prefabs into
  it. Its camera is not the one of the game, which stays where it is. It starts where you looked at the scene, and
  after Stop the Scene view goes on from where you flew. Clicks and keys there never reach the game.
- **Not in the Scene view while playing:** changing the [draw mode](#draw-modes) or **Shadows**, which are locked,
  snapping to vertices, edges and faces (snapping to steps and the grid works), dropping a material onto a mesh,
  **Drop to Ground**, the preview of a selected camera, the controls of particle systems, and the tools and the
  sidebar of packages. A tool of a package that is active when the game starts is switched off.
- **After Stop** the scene, its unsaved changes, the selection and the undo history are as they were before.
  Nothing that you changed in the game is saved. If a saved script starts the game over, the changes are gone too.
- **To keep a value,** use **Copy Component** in the Inspector while playing and **Paste Component Values**
  on the object of the scene after Stop. Copied objects can be pasted into the scene too.
- **Materials and post-processing profiles** selected in the Project panel change only in the game, and their
  files stay as they are. Tags, **Preload** and image settings cannot be changed until you stop the game.
- **Save** saves the open scene and [changed files](#saving-files) as usual, without the changes made in the game, and says **Changes made while
  playing are not saved.**
- **Project panel.** Creating, renaming, moving and deleting files is real, as always. A double-click on a mesh,
  **Add to Game** and dragging a file into the Hierarchy add to the game. Dropping an object of the game on the
  panel to make a prefab does not work; a message says so.
- **Prefabs.** The objects of a game are not connected to prefabs: no blue names, overrides, **Prefab** menu
  or **Duplicate Linked**.
- **Static objects** can be moved by hand without a warning. The [Console](#status-line-and-console) still
  warns when a script moves one.
- **Meshes and materials that a script made** have no file. Such a mesh is shown as **Made by a script**.
  Copying an object leaves it out.
- **Commands and shortcuts** such as `Delete` and `Ctrl+Z` act on the game after a click in the Scene view,
  Hierarchy, Inspector, Project panel or Game tab.
- The [AI Code panel](claude-code.md) and [packages](editor-packages.md) keep working on the scene. Sections and
  menu entries of packages are not shown for objects of the game, nor is the eye that hides objects.
- Only the first 20,000 objects are shown. What code draws without an entity is never listed.

### Test on a phone

Right of the buttons of Play in Editor are two joined buttons, a phone and a QR code:

- The **phone** starts a server with the open scene, unsaved changes included, and opens the
  **Test on Phone** window. The button is blue while the server is on. Click it again to stop the
  server.
- The **QR code** opens that window again if you closed it. It works only while the server is on.

The window shows a QR code and the address in it, such as `http://192.168.1.5:12345/`. Scan the
code with the camera of a phone on the same Wi-Fi as the computer, and the game opens in the
phone's browser. If the computer has several IPv4 addresses, the window also has a list of them;
choose another one if the page does not open. The firewall of the computer has to allow Easel to
use the network; Windows asks the first time. The **X** (or `Escape`) closes the window and leaves
the server on. **Stop Server** stops it.

The phone gets the scene as it was when the window opened. After changing the scene, open the window
again with the QR code button and reload the page on the phone; the address stays the same. Edited
scripts reload the game by themselves.

The server stops when you click the phone button again, open another project, reload the editor or
close Easel. It never starts by itself. There is no shortcut or menu command for it. See
[Testing on a phone](projects.md#testing-on-a-phone) for what differs from Play.

## Build Game

**File ▸ Build Game…** (`Ctrl+Shift+B`) opens the
**Build Game** window, which makes a finished game: a web build, or a desktop app. In
[prefab mode](#prefab-mode) it only shows "Leave prefab mode to build the game."

```
┌ Build Game ────────────────────────────────────────────────── X ┐
│ [New Build] │ New Build                                         │
│  History    │ Version          [Patch | Minor | Major] [0.1.4]  │
│             ├───────────────────────────────────────────────────┤
│             │ Scenes                                     2 of 2 │
│             │ ┌───────────────────────────────────────────────┐ │
│             │ │ ☑ scenes/Level                                │ │
│             │ │ ☑ scenes/Main                                 │ │
│             │ └───────────────────────────────────────────────┘ │
│             │ Start scene   [scenes/Main                     ▾] │
│             ├───────────────────────────────────────────────────┤
│             │ Build      [Web folder | Web zip | Windows app]   │
│             │ Destination   [dist                  ] [Choose…]  │
│             ├───────────────────────────────────────────────────┤
│             │ Minify                                       (on) │
├─────────────┴───────────────────────────────────────────────────┤
│                                                         [Build] │
└─────────────────────────────────────────────────────────────────┘
```

- **Version** is the version of this build: major, minor and patch, such as `0.1.4`. It goes up by
  itself: **Patch**, chosen at first and again after each build, makes `0.1.4` of `0.1.3`, **Minor**
  `0.2.0` and **Major** `1.0.0`. It skips versions that are in the [history](#build-history). Any other
  version can be typed: three numbers of up to six digits, without letters. The first build is `0.0.1`.
  A build that fails does not use up its version. If the version is in the history already, **Replace
  build 0.1.4?** asks before building; the old build is deleted once the new one is finished.
- **Scenes** lists every `*.scene.json` in `public/`, by its path there without the extension, all
  checked at first, and says how many are. A scene that is unchecked is left out. New scenes are
  checked. At least one has to be.
- **Start scene** lists the checked scenes. It is the scene the built game opens with. At first it
  is the [start scene of the project](#settings), or else `scenes/Main`.
- **Build** says what to make:
  - **Web folder**, for a web server.
  - **Web zip**, with `index.html` at its top, as sites such as itch.io expect.
  - **Windows app**, a folder with a program that players start, such as `My Game.exe`, for Steam or to send to
    friends. It needs nothing installed. Only offered while Easel runs on Windows. See [Desktop apps](projects.md#desktop-apps).
- **Destination** is relative to the project or a full path. The default is `dist` for a web folder,
  `build/<project name in lower case with hyphens>.zip` for a zip file and `build/windows/<project name>` for an app.
  **Choose…** asks for one.
- **Minify**, on at first, makes every file of the game as small as it gets, without comments. It does
  not make the game slower. Turn it off to read the code of a build in
  the developer tools of a browser. See [Minified builds](projects.md#minified-builds).
- **Steps of packages** have a puzzle piece, the name of the package and a switch each, above **Minify**. They
  are there while a [linked package](packages.md) that [adds to Build Game](editor-packages.md#build-game)
  runs in the editor. A step can have options of its own. What it makes goes into its own **Destination**, or
  into the game if there is none. Some steps are only for desktop apps, such as the one that lets players host
  [multiplayer](packages.md#multiplayer) games, and are there while **Windows app** is chosen. A step that is off makes nothing, but its package can still name files that
  the game needs, such as prefabs that only a server spawns.
- **Update the Easel files of this project?** comes after **Build** if the game is from an older Easel and
  its files do not know something that its scenes or prefabs have:
  [static objects](scene-format.md#static-objects), which they would draw one by one, or a camera with
  [post-processing](post-processing.md), which they would not show. **Update and Build** replaces `easel-packages.mjs`, `.easel/refresh-prefabs.mjs` and the files in
  `src/easel/`, and nothing else. Files that someone changed are listed, and go to the Recycle Bin or Trash
  (**Replace and Build**). **Build Without** builds a game that is drawn slower or without the effects, and
  **Cancel** does nothing. Easel does not ask if the project uses a part of Easel that is a
  [package](packages.md) now and does not have that package.
- **Build** reads the saved files. With unsaved changes in the open scene or
  [another file](#saving-files) the button reads **Save and Build**, and saves all of them first.

Building takes a few seconds, or longer with steps of packages. The window says
what it does meanwhile, a line moves along the top of the
buttons, and a brush paints an [easel](#the-editor-window) over the choices of **New Build**. **Cancel** stops it and leaves the last build as it was; at the very end, while the last build is
replaced, it is too late for that. The window can be closed while it builds; a notification then
tells how it went. Closing the project or reloading the editor cancels the build. When it is done, a line above the buttons for the game says how many files there
are, how large they are and where, and **Show in Folder** opens the folder or shows the zip file.
Each step of a package that made something has a line
too, and what it could not do is shown above the lines. A build that fails says why there, and
leaves an earlier build as it was. Stop a program in the folder of a step that
still runs before you build into it again.

Assets that the game does not use are left out of the build: images, models, sounds and other files
that no scene in it, setting or script names. The project keeps them. After building, **Left out 12
files that the game does not use (34 MB)** above the buttons opens a list of them. If a script loads
one of them in a way that Easel cannot see, give the file a tag in the Inspector and build again. See
[Which assets are in a build](projects.md#which-assets-are-in-a-build).

A folder that is built into has its contents replaced, apart from names that start with a dot,
such as `.git`. The game, the folders of packages and the copy in the
[history](#build-history) are replaced together at the very end. If one of them cannot be, for example because a program in it runs, all stay as they
were. The folder has to be new, empty, `dist` of the project, or an earlier build, which has
an `easel-build.json` file. It cannot be in `public/`, `src/`, `.easel/` or `node_modules/`, or
have the project in it. The same goes for the folders that steps of packages fill, which also cannot be
`dist` with other files in it, or in the folder of the game or of another step, or the other way around. See
[Building the game](projects.md#building-the-game) for what is in a build and how to put it online.

### Build history

The project keeps a copy of every build that succeeded, of the game and what packages made, whatever the
**Destination** is. Of a desktop app, that is all but the browser in it, which is the same in each. The tab **History** on the left of the Build Game window lists them, the newest first, with
how many there are and how much space they take together. Each has:

- Its version, how long ago it was built (point at it for the date and time), the size of everything
  together, how many scenes it has (point at it for their names) and **not minified** if **Minify** was off.
- A globe for the web build, dimmed if the build does not have it, and the icon of each step of a package
  that made something, a puzzle piece if it is not there now. Point at one for its size and the number of files.
- **Show in Folder**, which opens its [folder](projects.md#stored-builds), `.easel/builds/<version>/`.
- **Delete**, which asks first and then deletes it for good, not into the Recycle Bin. What was built
  into the **Destination** stays. Stop a program that runs from there first.

Builds are only deleted by hand, so delete old ones if they take too much space. They are not in version
control: everyone on the project has the builds of their own computer, but all count on from the same
version. The history cannot be changed while a build runs.

Not possible: starting a build from the history (serve its `game/` folder with any static web server),
notes on builds, and reading the version in the code of the game.

Also not possible with Build Game: apps for macOS, Linux and phones, installers, uploading to a host or to Steam,
and building from the command line with these choices.
