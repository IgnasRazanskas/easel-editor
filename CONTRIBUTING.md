# Contributing

Thanks for helping out. A few things keep the project easy to work on.

## Setting up

You need Node.js 22.13 or newer (see `.nvmrc`).

```sh
npm install
npm run dev
```

| Script             | What it does                                                                 |
| ------------------ | ---------------------------------------------------------------------------- |
| `npm run dev`      | Starts the editor with hot reload                                            |
| `npm run build`    | Builds into `out/`                                                           |
| `npm start`        | Runs the built app                                                           |
| `npm run package`  | Builds, and makes the files of a release for your system in `dist/`          |
| `npm test`         | Unit tests (Vitest)                                                          |
| `npm run test:e2e` | Launches the built app and drives it (Playwright); run `npm run build` first |
| `npm run check`    | Typecheck, lint, format check and unit tests, as CI does                     |
| `npm run release`  | [Releases](#releasing) a new version                                         |

## How it is organised

```
src/
  main/        Electron main process: windows, native menus, file dialogs
    projects/  Creating, opening and scanning projects, reading their scripts, and the files with
               their settings (`settings.ts`)
    play/      Game windows, and the Vite server they load the project's scripts from
      runtime/ The page in those windows. It runs in the browser, next to the project's code
    claude/    Runs Claude Code and Codex, keeps the chats and the versions of the project to go back
               to, and has the instructions they get about Easel (`instructions.md`). The tools they
               have are in `shared/claude-tools.ts` and `ui/claude-tools.ts`
  preload/     Exposes a small typed API (window.easel) to the editor
  shared/      Types and data used by both sides (IPC contract, built-in assets)
  renderer/src/
    core/      Scene model: GameObject, components, Scene, serialization, editor state.
               No rendering, so it is unit-tested in Node.
      prefabs/ Prefabs, their instances and overrides
    viewport/  PlayCanvas scene view: mirrors the core scene, camera, picking, gizmos
    ui/        Panels and widgets, plain DOM + TypeScript. `dock-tree.ts` describes how the
               panels are arranged, `dock.ts` shows that. `user-settings.ts` describes what is
               remembered for the user, `remember-view.ts` does it
    extensions/ What packages can add to the editor: `editor-api.ts` describes it for them, and
               `extension-host.ts` starts and stops them
    launcher/  The list of projects the app starts with, and the changelog next to it
e2e/           End-to-end tests against the real Electron app
scripts/       Releasing a new version
```

The core scene is the source of truth. The viewport and panels listen to its change events and
update themselves; edits from the gizmo or inspector go back through the core model.

Undo works by recording those change events: each one carries its old and new state, so
`core/history.ts` can reverse any of them without knowing what feature made it. Group a user
action into one undo step with `editor.history.transact(label, fn)`, or `begin`/`end` for
continuous edits like drags.

To add a component: create a class extending `Component` in `core/components/` that declares its
properties (plain data) in the constructor and changes them only through `setProperties`; that
is all it takes for saving, the Inspector refresh and undo to work. Register it in
`core/components/registry.ts`, mirror it in `viewport/scene-sync.ts`, and add its fields in
`ui/inspector-panel.ts`.

Each project notes the Easel that had it open last, and an older one warns once before it opens the
project. That covers new components and fields. Only when a change makes an older Easel misread or break
the files of a project, raise `PROJECT_FORMAT` in `src/main/projects/easel-version.ts`, so that it refuses
to open them, and bring projects of the lower number up to date in the same change. Every Easel has to
open the projects of all releases before it.

Each Easel is made for one exact version of PlayCanvas, which new projects get too. To update it, run
`npm install --save-exact playcanvas@<version>`, try the Scene view, Play and a build, and name the
version in the release notes.

## Before you open a pull request

```sh
npm run check        # typecheck, lint, format check, unit tests
npm run build
npm run test:e2e     # end-to-end tests against the built app
```

CI runs the same steps on every push and pull request, on Linux. A pull request can be merged only when
the **CI passed** check is green. The computers of GitHub with Windows are too slow for the end-to-end
tests, so [`npm run release`](#releasing) runs those on a PC with Windows.

`npm run format` fixes formatting.

## Tests

- Put unit tests next to the code as `*.test.ts`. Logic that does not need WebGL belongs in
  `src/renderer/src/core` or in a pure module such as `viewport/camera-math.ts`, where it can be
  tested in Node.
- Add an end-to-end test in `e2e/` for behaviour you can only see in the running editor.

## Files that games get from Easel

A game has copies of files of `src/main/projects/template/`, and Easel replaces older ones when a game
needs that. It only does so without asking if nobody changed them, which it knows from the list in
`src/main/projects/game-files-history.json`. After a change to these files, add them to the list:

```sh
node scripts/game-files-history.mjs
```

A test fails if they are missing.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org):

```
type(scope): short summary in the imperative
```

Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `style`, `build`, `ci`, `chore`.
Scopes used so far: `core`, `viewport`, `ui`, `project`, `shell`, `e2e`, `tooling`, `deps`.

Examples: `feat(viewport): add snapping to the move gizmo`,
`fix(core): keep world scale when reparenting`.

Keep commits small and focused; explain the why in the body when it is not obvious.

The subjects of `feat` and `fix` commits become the changelog of the next release, which users read
in Easel itself. Commits of the other types are not in it.

## Releasing

On `master`, with everything committed:

```sh
npm run release                  # names the version itself
npm run release -- 1.0.0         # or major, minor, patch
npm run release -- --dry-run     # only shows the changelog
```

It shows the version and its changelog, tests Easel on your own computers, and asks before it changes
anything. With new features it is a minor version (`0.1.0` to `0.2.0`), with only fixes a patch
(`0.1.0` to `0.1.1`). The changelog has the `feat` and `fix` commits since the last release. The first
release has the version in `package.json` and no list.

Run it on Windows, as GitHub tests only on Linux. It runs `npm test` and the end-to-end tests, which open
windows that you should not click in. The end-to-end tests also run on a computer with Linux and a
graphics card, if you say once where it is:

```sh
git config easel.linux me@laptop
```

It needs Node, `xvfb-run` and a login with an SSH key. The tests run in a new folder in the home of that
user, which is deleted afterwards. A slow laptop can take half an hour: `--skip-linux` leaves it out,
and `--skip-tests` leaves out all tests but those on GitHub.

After a yes, it commits the version, puts the changelog in the message of a tag, and pushes `master` and
the tag as a candidate, such as `candidate/v0.2.0`. That starts the
[Release](.github/workflows/release.yml) action, which runs all of CI with the end-to-end tests, and then
builds the installers for Windows, macOS and Linux. Only if everything passes, it makes the tag `v0.2.0`
and adds the installers to the releases with the changelog. Until then users see nothing of it.

Easel reads that list of releases to tell users about an update. While the repository is private, only
people with access can download the installers or see updates: Easel then reads the `v` tags with their
Git.

If a check or build fails for a reason outside the code, choose **Re-run failed jobs** on the page of
the action. Otherwise commit a fix and run `npm run release` again: the version was not released, so its
number is used again, unless the changes since the last release now ask for another. To try the installers without a release, start the action
by hand on GitHub (**Actions ▸ Release ▸ Run workflow**), or run `npm run package` for your own system.
