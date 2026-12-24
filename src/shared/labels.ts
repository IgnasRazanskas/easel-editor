/** Turns a name from code into a label, like Unity: `moveSpeed` → `Move Speed`. */
export function labelFromName(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])|[_-]+/g, '$1 $2').trim();
  return words.replace(/(^|\s)[a-z]/g, (start) => start.toUpperCase());
}
