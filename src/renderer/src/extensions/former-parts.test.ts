import { expect, it, vi } from 'vitest';
import { FORMER_PARTS } from '../../../shared/former-parts';
import type { PackageOffer } from '../ui/package-manager';
import { askForFormerParts } from './former-parts';

const [net] = FORMER_PARTS;

it('asks for the package of a part only when the project lacks it', async () => {
  const offer = vi.fn((_url: string, _about: PackageOffer) => Promise.resolve(true));
  await askForFormerParts({ find: () => Promise.resolve([]), offer });
  expect(offer).not.toHaveBeenCalled();
  await askForFormerParts({ find: () => Promise.resolve([net!.package]), offer });
  expect(offer).toHaveBeenCalledOnce();
  expect(offer.mock.lastCall![0]).toBe(net!.url);
  expect(offer.mock.lastCall![1]).toMatchObject({
    title: 'This project needs the package Multiplayer',
    text: expect.stringContaining('Your files and names stay as they are') as string,
  });
});
