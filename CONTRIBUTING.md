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
