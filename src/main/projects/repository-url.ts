/** Checks the address of a repository. It ends up in the files of projects, which others read. */
export function repositoryUrl(text: string): string {
  const typed = text.trim();
  let url: URL;
  try {
    url = new URL(/^[\w-]+(?:\.[\w-]+)+\//.test(typed) ? `https://${typed}` : typed);
  } catch {
    throw new Error(ADDRESS_HINT);
  }
  if (url.username || url.password) {
    throw new Error('Leave the user name and password out of the address. Git remembers sign-ins.');
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (url.protocol !== 'https:' || parts.length === 0 || url.search || url.hash) {
    throw new Error(ADDRESS_HINT);
  }
  if (/^(?:www\.)?github\.com$/.test(url.hostname)) {
    if (parts.length !== 2) throw new Error(ADDRESS_HINT);
    return `https://github.com/${parts.join('/').replace(/\.git$/, '')}`;
  }
  return url.origin + '/' + parts.join('/');
}

const ADDRESS_HINT =
  'Enter the https address of a whole Git repository, such as https://github.com/name/repository.';

/** Whether two addresses lead to the same repository. The large sites ignore case. */
export function isSameRepository(a: string, b: string): boolean {
  const plain = (url: string): string => url.toLowerCase().replace(/(?:\.git)?\/*$/, '');
  return plain(a) === plain(b);
}
