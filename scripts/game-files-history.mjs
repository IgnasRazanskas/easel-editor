// Lists every version of the files that Easel copies into games, so that it can bring those of an
// older game up to date and still tell when someone changed one. Run it after changing one of them:
//
//   node scripts/game-files-history.mjs
//
// It adds what is in the history of the repository and in the folder now, and never forgets one.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const template = 'src/main/projects/template/';
const list = join(root, 'src/main/projects/game-files-history.json');
const isCopied = (path) => /^(?:easel-packages\.(?:mjs|d\.mts)|src\/easel\/[^/]+)$/.test(path);

const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 100_000_000 });
/** Like in src/main/projects/game-files.ts. */
const codeOf = (text) =>
  createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex').slice(0, 16);

let known = {};
try {
  known = JSON.parse(readFileSync(list, 'utf8'));
} catch {
  // This is the first time.
}
const codes = new Map(Object.entries(known).map(([path, found]) => [path, new Set(found)]));
const add = (path, text) => {
  if (!codes.has(path)) codes.set(path, new Set());
  codes.get(path).add(codeOf(text));
};

const blobs = new Map();
const log = git(
  'log',
  '--all',
  '--full-history',
  '-m',
  '--format=',
  '--raw',
  '--no-abbrev',
  '--',
  template,
);
for (const line of log.split('\n')) {
  const [, blob, path] = /^:\d+ \d+ \w+ (\w+) [AM]\t(.+)$/.exec(line) ?? [];
  if (blob && isCopied(path.slice(template.length))) blobs.set(blob, path.slice(template.length));
}
for (const [blob, path] of blobs) add(path, git('cat-file', 'blob', blob));
for (const file of readdirSync(join(root, template), { recursive: true })) {
  const path = file.replaceAll('\\', '/');
  if (isCopied(path)) add(path, readFileSync(join(root, template, path), 'utf8'));
}

const sorted = [...codes].sort(([a], [b]) => (a < b ? -1 : 1));
const contents = Object.fromEntries(sorted.map(([path, found]) => [path, [...found].sort()]));
writeFileSync(list, JSON.stringify(contents, null, 2) + '\n');
console.log(`${sorted.length} files, ${sorted.flatMap(([, found]) => [...found]).length} versions`);
