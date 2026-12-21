import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { NetworkInterfaceInfo } from 'node:os';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { networkAddresses, PhoneServer } from './phone-server';
import type { Game } from './play-server';

let root: string;
let addresses: string[];
let server: PhoneServer;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-phone-'));
  mkdirSync(join(root, 'game'));
  writeFileSync(join(root, 'game', 'package.json'), '{ "name": "game" }');
  addresses = ['127.0.0.1'];
  server = new PhoneServer(join(root, 'game'), join(root, 'cache'), () => addresses);
});

afterEach(async () => {
  await server.stop();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const game = (name: string) => (): Promise<Game> =>
  Promise.resolve({ project: 'Game', scene: JSON.stringify({ name, objects: [] }), scripts: [] });

/** The module that starts the game the address shows now. */
async function entryAt(url: string): Promise<string> {
  const page = await (await fetch(url)).text();
  const [, entry] = /src="([^"]*\/game\/[^"]*)"/.exec(page) ?? [];
  return (await fetch(new URL(entry!, url))).text();
}

it('serves the latest scene at one address until it is stopped', async () => {
  const [url] = await server.start(game('First'));
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  expect(await entryAt(url!)).toContain('First');

  expect(await server.start(game('Second'))).toEqual([url]);
  expect(await entryAt(url!)).toContain('Second');

  await server.stop();
  await expect(fetch(url!)).rejects.toThrow();
  expect(await server.start(game('Third'))).toEqual([url]);
  expect(await entryAt(url!)).toContain('Third');
});

it('does not stay on when it is stopped while it starts', async () => {
  const starting = server.start(game('First'));
  await server.stop();
  const [url] = await starting;
  await expect(fetch(url!)).rejects.toThrow();
});

it('gives an address for each network, and says when there is none', async () => {
  addresses = ['192.168.1.5', '10.0.0.5'];
  const urls = await server.start(game('First'));
  expect(urls.map((url) => new URL(url).hostname)).toEqual(addresses);
  addresses = [];
  await expect(server.start(game('First'))).rejects.toThrow('not connected');
});

it('puts the address a phone most likely reaches first', () => {
  const at = (address: string, internal = false, family = 'IPv4'): NetworkInterfaceInfo =>
    ({ address, internal, family }) as NetworkInterfaceInfo;
  expect(
    networkAddresses({
      'vEthernet (WSL)': [at('172.20.0.1')],
      'VMware Network Adapter VMnet8': [at('192.168.80.1')],
      'Loopback Pseudo-Interface 1': [at('127.0.0.1', true)],
      Bluetooth: [at('169.254.3.4')],
      Ethernet: [at('10.0.0.5')],
      'Wi-Fi': [at('fe80::1', false, 'IPv6'), at('192.168.1.5')],
    }),
  ).toEqual(['192.168.1.5', '10.0.0.5', '192.168.80.1', '172.20.0.1']);
});
