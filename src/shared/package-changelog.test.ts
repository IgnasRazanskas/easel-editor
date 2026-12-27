import { expect, it } from 'vitest';
import { notesOf, readChangelog } from './package-changelog';

it('reads the notes of each version, the newest first', () => {
  const text = `# Changelog

All that is new.

## [Unreleased]
- Not finished

## [1.10.0](https://github.com/a/b) - 2026-12-24
### Added
- Shaking

\`\`\`md
## 9.9.9
\`\`\`

## Version 1.9.0

## v2.0.0-beta.1: a preview
Try it.

[1.10.0]: https://github.com/a/b
`;
  const changelog = readChangelog(text.replaceAll('\n', '\r\n'));
  expect(changelog).toEqual([
    { version: 'v2.0.0-beta.1', notes: 'Try it.' },
    { version: '1.10.0', notes: '### Added\n- Shaking\n\n```md\n## 9.9.9\n```' },
    { version: '1.9.0', notes: '' },
  ]);
  expect(notesOf(changelog, 'v1.10')).toContain('Shaking');
  expect(notesOf(changelog, 'v1.0.0')).toBe('');
  expect(readChangelog('Nothing here')).toEqual([]);
});
