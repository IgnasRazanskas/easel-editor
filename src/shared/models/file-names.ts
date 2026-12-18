import { fileNameProblem } from '../project';

/** Makes a file name, without extension, out of any name that a model gives its parts. */
export function toFileName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\p{Cc}]+/gu, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 80)
    .trimEnd();
  if (cleaned === '') return 'Unnamed';
  return fileNameProblem(cleaned) ? `_${cleaned}` : cleaned;
}

/** Adds a number to a name that is taken: `Bone`, `Bone (1)`, `Bone (2)`. The result is taken too. */
export function uniqueName(name: string, taken: Set<string>): string {
  let unique = name;
  for (let i = 1; taken.has(unique); i++) unique = `${name} (${i})`;
  taken.add(unique);
  return unique;
}
