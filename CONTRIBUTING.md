# Contributing

Thanks for helping out. A few things keep the project easy to work on.

## Before you open a pull request

```sh
npm run check        # typecheck, lint, format check, unit tests
npm run build
npm run test:e2e     # end-to-end tests against the built app
```

CI runs the same steps on every push and pull request, and the end-to-end tests on Linux,
Windows and macOS. A pull request can be merged only when the **CI passed** check is green.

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

It shows the version and its changelog, and asks before it changes anything. With new features it is a
minor version (`0.1.0` to `0.2.0`), with only fixes a patch (`0.1.0` to `0.1.1`). The changelog has
the `feat` and `fix` commits since the last release. The first release has the version in
`package.json` and no list.

After a yes, it commits the version, puts the changelog in the message of a tag such as `v0.2.0`, and
pushes `master` and the tag. The tag starts the [Release](.github/workflows/release.yml) action, which
builds the installers for Windows, macOS and Linux and adds them to the releases with the changelog.
Easel reads that list of releases to tell users about an update. While the repository is private, only
people with access can download the installers or see updates: Easel then reads the tags with their
Git, which can be a few minutes before the installers are there.

If a build fails for a reason outside the code, choose **Re-run failed jobs** on the page of the
action. Otherwise fix it and release again. To try the installers without a release, start the action
by hand on GitHub (**Actions ▸ Release ▸ Run workflow**), or run `npm run package` for your own system.
