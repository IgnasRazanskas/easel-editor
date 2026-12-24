/** The website that lists packages, and what a link that is dragged from it says. */

export const PACKAGE_SITE = 'https://easel.ignasr.com';

/** Answers which packages are listed there, and counts how often they are downloaded. */
export const PACKAGE_SERVER = 'https://easel-server.ignasr.com';

/**
 * The address of the repository in a link of the website, such as
 * `https://easel.ignasr.com/packages/ada/tween/?add=https://github.com/ada/tween`.
 * Null for any other link, so that no other website can offer packages with a drop.
 */
export function packageInLink(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  const repository = url.searchParams.get('add');
  if (url.origin !== PACKAGE_SITE || !repository) return null;
  return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repository) ? repository : null;
}
