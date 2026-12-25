// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { FORMER_PARTS } from '../../../shared/former-parts';
import type { PackageCommand } from '../../../shared/ipc';
import type { LocalPackage } from '../../../shared/packages';
import type { PackageOffer } from '../ui/package-manager';
import { PackageCommands } from './commands';
import { FormerParts } from './former-parts';

const [net] = FORMER_PARTS;

it('has the menu item of a part until its package is there, and asks when it is missing', async () => {
  let shown: PackageCommand[] = [];
  let missing: string[] = [];
  const commands = new PackageCommands((next) => (shown = next));
  const offer = vi.fn((_url: string, _about: PackageOffer) => Promise.resolve(true));
  const parts = new FormerParts({ commands, find: () => Promise.resolve(missing), offer });
  parts.update([]);
  await Promise.resolve();
  expect(shown).toMatchObject([{ title: net!.menuItem, menu: 'file' }]);
  expect(commands.run(shown[0]!.id)).toBe(true);
  expect(offer.mock.lastCall![0]).toBe(net!.url);
  expect(offer.mock.lastCall![1].text).toContain(`File ▸ ${net!.menuItem} again`);

  parts.update([{ name: net!.package, linked: true } as LocalPackage]);
  await Promise.resolve();
  expect(shown).toEqual([]);

  offer.mockClear();
  await parts.askForMissing();
  expect(offer).not.toHaveBeenCalled();
  missing = [net!.package];
  await parts.askForMissing();
  expect(offer).toHaveBeenCalledOnce();
  expect(offer.mock.lastCall![1]).toMatchObject({
    title: 'This project needs the package Multiplayer',
    text: expect.stringContaining('Your files and names stay as they are') as string,
  });
});
