import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { programFilesProblem, type ProgramFile } from '../../shared/program-files';
import { ProgramDownloads } from './program-downloads';

const PROGRAM = 'program '.repeat(20_000);
const LIBRARY = 'library';
let folder: string;
let server: Server;
let address: string;
let asked: string[];
let downloads: ProgramDownloads;
const onProgress = vi.fn();
const options = { signal: new AbortController().signal, onProgress };

const fileOf = (path: string, text: string): ProgramFile => ({
  url: `${address}/${path}`,
  sha256: createHash('sha256').update(text).digest('hex'),
  size: text.length,
});

beforeEach(async () => {
  onProgress.mockReset();
  folder = mkdtempSync(join(tmpdir(), 'easel-downloads-'));
  asked = [];
  server = createServer(({ url }, response) => {
    asked.push(url!);
    if (url === '/program.gz') response.end(gzipSync(PROGRAM));
    else if (url === '/endless.gz') response.end(gzipSync(Buffer.alloc(50_000_000)));
    else if (url === '/library') response.end(LIBRARY);
    else response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  downloads = new ProgramDownloads(folder, fetch);
});
afterEach(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

it('downloads files once, unpacked and next to each other', async () => {
  const files = {
    'bake.exe': fileOf('program.gz', PROGRAM),
    'bake.dll': fileOf('library', LIBRARY),
  };
  const both = [downloads.get('trees', files, options), downloads.get('trees', files, options)];
  const [path, same] = await Promise.all(both);
  expect(same).toBe(path);
  expect(path!.startsWith(downloads.folderOf('trees'))).toBe(true);
  expect(readFileSync(join(path!, 'bake.exe'), 'utf8')).toBe(PROGRAM);
  expect(readFileSync(join(path!, 'bake.dll'), 'utf8')).toBe(LIBRARY);
  expect(asked).toEqual(['/program.gz', '/library']);
  expect(onProgress.mock.calls[0]).toEqual([0]);
  expect(onProgress).toHaveBeenLastCalledWith(1);
  expect(readdirSync(downloads.folderOf('trees'))).toHaveLength(1);

  // One that is damaged is downloaded again.
  rmSync(join(path!, 'bake.dll'));
  expect(await new ProgramDownloads(folder, fetch).get('trees', files, options)).toBe(path);
  expect(existsSync(join(path!, 'bake.dll'))).toBe(true);
});

it('keeps nothing that is not what the package expects', async () => {
  const other = { ...fileOf('library', LIBRARY), sha256: '0'.repeat(64) };
  const wrong = [
    [{ 'a.exe': other }, 'The a.exe from 127.0.0.1 is not the one that the package expects.'],
    [{ 'a.exe': fileOf('endless.gz', PROGRAM) }, 'is not the one'],
    [{ 'a.exe': fileOf('gone', 'x') }, 'Could not download a.exe: 127.0.0.1 answered 404.'],
    [{ 'a.exe': { ...fileOf('', 'x'), url: 'http://127.0.0.1:1/a' } }, 'Could not download a.exe'],
  ] as const;
  for (const [files, message] of wrong) {
    await expect(downloads.get('trees', files, options)).rejects.toThrow(message);
  }
  expect(readdirSync(downloads.folderOf('trees'))).toEqual([]);
});

it('can be cancelled, and tried again', async () => {
  const cancel = new AbortController();
  const files = { 'bake.exe': fileOf('program.gz', PROGRAM) };
  const cancelled = downloads.get('trees', files, {
    signal: cancel.signal,
    onProgress: () => cancel.abort(new Error('Not now')),
  });
  await expect(cancelled).rejects.toThrow('Not now');
  expect(readdirSync(downloads.folderOf('trees'))).toEqual([]);
  expect(existsSync(await downloads.get('trees', files, options))).toBe(true);
});

it('deletes files that nobody has asked for in a long time', async () => {
  const [old, used] = [
    { 'old.exe': fileOf('library', LIBRARY) },
    { 'used.exe': fileOf('library', LIBRARY) },
  ];
  const paths = [
    await downloads.get('trees', old, options),
    await downloads.get('trees', used, options),
  ];
  const past = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000);
  for (const path of paths) utimesSync(path, past, past);
  await downloads.get('trees', used, options);
  await downloads.get('trees', { 'new.exe': fileOf('library', LIBRARY) }, options);
  expect(paths.map((path) => existsSync(path))).toEqual([false, true]);
});

it('says what is wrong with files that a package asks for', () => {
  const good = { url: 'https://example.com/a.gz', sha256: 'a'.repeat(64), size: 1 };
  expect(programFilesProblem({ 'a.exe': good })).toBeNull();
  expect(programFilesProblem({})).toBe('There is no file to download.');
  expect(programFilesProblem({ '../a': good })).toContain('A name cannot');
  expect(programFilesProblem({ a: { ...good, url: 'http://example.com/a' } })).toContain(
    'https://',
  );
  expect(programFilesProblem({ a: { ...good, sha256: 'A'.repeat(64) } })).toContain('sha256');
  expect(programFilesProblem({ a: { ...good, size: 0.5 } })).toContain('size');
});
