import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addServer, hasServer } from './add-server';
import { createProject } from './create-project';
import { ProjectScanner } from './scanner';

let parent: string;
let root: string;
const read = (path: string): string => readFileSync(join(root, 'server', path), 'utf8');
const write = (path: string, text: string): void =>
  writeFileSync(join(root, 'server', path), text, 'utf8');

beforeEach(async () => {
  parent = mkdtempSync(join(tmpdir(), 'easel-server-'));
  root = join(parent, 'Tag');
  await createProject(root);
});
afterEach(() => rmSync(parent, { recursive: true, force: true }));

it('adds a server that runs the first scene of the project', async () => {
  expect(hasServer(root)).toBe(false);
  await addServer(root);
  expect(hasServer(root)).toBe(true);
  expect(read('README.md')).toMatch(/^# The server of Tag\n/);
  expect(read('.gitignore')).toContain('target/');
  expect(read('Cargo.toml')).toContain('crates/easel-net-server');
  for (const crate of ['easel-net', 'easel-net-client', 'easel-net-server', 'easel-net-steam']) {
    expect(read(`crates/${crate}/Cargo.toml`)).toContain(`name = "${crate}"`);
    expect(existsSync(join(root, 'server/crates', crate, 'src/lib.rs'))).toBe(true);
  }
  const { public: folder, scene } = JSON.parse(read('server.json')) as Record<string, string>;
  expect(existsSync(join(root, 'server', folder!, scene!))).toBe(true);
});

it('only replaces the files of Easel in a server that is there', async () => {
  await addServer(root);
  write('src/main.rs', '// my game');
  write('server.json', '{}');
  write('crates/easel-net/src/lib.rs', '// old');
  await addServer(root);
  expect(read('src/main.rs')).toBe('// my game');
  expect(read('server.json')).toBe('{}');
  expect(read('crates/easel-net/src/lib.rs')).toContain('PROTOCOL_VERSION');
});

it('leaves a folder alone that is something else', async () => {
  mkdirSync(join(root, 'server'));
  write('index.js', 'export {}');
  await expect(addServer(root)).rejects.toThrow(/not a server of Easel/);
  expect(existsSync(join(root, 'server/Cargo.toml'))).toBe(false);
});

it('keeps what Rust builds out of the project', async () => {
  await addServer(root);
  mkdirSync(join(root, 'server/target/doc'), { recursive: true });
  write('target/doc/rotate.mjs', readFileSync(join(root, 'src/scripts/rotate.mjs'), 'utf8'));
  const { scripts } = await new ProjectScanner(root).scan();
  expect(scripts.map(({ path }) => path)).toEqual(['src/scripts/rotate.mjs']);
});
