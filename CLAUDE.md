# Easel Editor

## Checks

Before a local commit, choose the smallest check that covers what could break.

- For docs, agent instructions, or purely visual UI changes such as spacing or colors,
  review the diff and skip automated tests. Check the affected view if useful.
- For behavior changes, including UI interactions, run only relevant tests, for example
  `npm test -- src/renderer/src/viewport/camera-math.test.ts`. If no test covers the
  change, verify the affected behavior directly when practical.
- Reserve `npm run check` for changes with broad impact that focused checks cannot cover,
  explicit requests, and pull request preparation. Follow [CONTRIBUTING.md](CONTRIBUTING.md)
  for the full pre-PR checks.

Fix failures and rerun the affected checks.

## Documentation

`docs/` describes every feature of Easel for an agent that will make games, scenes and prefabs
without seeing the editor or running it. It says what each feature does, how it looks and is used
in the editor, and how it is written in the files of a project. See [docs/README.md](docs/README.md).

- Every change that users or the files of a project can notice updates `docs/` in the same
  commit: a new or changed feature, panel, menu, shortcut, component, field, script tag, file
  format or default. A change that removes a feature removes it from the docs too.
- Write for a reader who has only the docs and the project's files. Give exact names, field
  names, defaults, limits and file paths, and a JSON or code example for anything written in a
  file. Say what is not possible yet, so the reader does not try it.
- Keep `README.md` for people; it may link to `docs/` instead of repeating it.

## Instructions of the AI Code panel

The AI in the editor's own panel, Claude or ChatGPT, learns how to work from
`src/main/claude/instructions.md`, and reads `docs/` with a tool. Every new or changed editor feature
updates them in the same commit:

- Say in `instructions.md` when to use the feature and what to avoid. Keep it short: it is sent with
  every chat, and the details belong in `docs/`.
- If the feature changes scenes, prefabs or the project in a way the tools cannot do yet, add it to
  `src/shared/claude-tools.ts` and `src/renderer/src/ui/claude-tools.ts`, and to the list in
  [docs/claude-code.md](docs/claude-code.md).
- Do not name a page in `docs/` `claude.md`: where file names ignore case, that is a `CLAUDE.md`.
