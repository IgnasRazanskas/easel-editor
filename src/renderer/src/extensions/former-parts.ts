import { FORMER_PARTS } from '../../../shared/former-parts';
import type { PackageOffer } from '../ui/package-manager';

export interface FormerPartsOptions {
  /** The names of the packages that the project lacks for what it uses. */
  find(): Promise<string[]>;
  /** Asks the user whether to add the package from this repository. */
  offer(url: string, about: PackageOffer): Promise<boolean>;
}

/**
 * Asks for the packages of what Easel once had itself, if the project uses that without them. Call
 * once the project is open. Resolves when the user has answered.
 */
export async function askForFormerParts({ find, offer }: FormerPartsOptions): Promise<void> {
  const missing = await find();
  for (const part of FORMER_PARTS.filter((part) => missing.includes(part.package))) {
    await offer(part.url, {
      title: `This project needs the package ${part.title}`,
      text: `${part.title} was a part of Easel, and is a package of its own now. Your files and names stay as they are. Without the package, ${part.loss}.`,
    });
  }
}
