# Easel Editor

Read [CLAUDE.md](CLAUDE.md) before editing. Its checks and documentation rules apply to Codex
too. Follow [CONTRIBUTING.md](CONTRIBUTING.md) for tests and pull request checks.

## Commit as you work

- Check `git status` before editing. Preserve existing work, including staged changes.
- Commit every completed change locally without waiting for a reminder. Split larger tasks into
  small, coherent commits as you go. Include the relevant tests and documentation in each step.
- Choose checks for each commit using [Checks in CLAUDE.md](CLAUDE.md#checks). If a failure
  blocks the commit, explain what failed and what remains uncommitted.
- Stage only the files or hunks for that step and review the diff before committing.
- Use lowercase Conventional Commits with an imperative summary, such as
  `fix(scene): keep world position when reparenting`. Explain why in the body when needed.
- Check `git status` when finished to make sure all your changes are committed.
  Never push unless the user explicitly asks.

## Keep the docs in sync

Update [docs/](docs/README.md) in the same commit as any change users can see or that affects
project files. Remove descriptions of features you remove. Write for someone making a game
without opening Easel. Describe the editor controls and the on-disk representation, including
exact names, paths, defaults, limits and examples. Keep the root README for people.

Also update the [instructions of the Claude Code panel](CLAUDE.md#instructions-of-the-claude-code-panel)
with every new or changed editor feature.
