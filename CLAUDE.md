# Easel Editor

## Checks

Run `npm run check` before each commit and fix anything it reports.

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
