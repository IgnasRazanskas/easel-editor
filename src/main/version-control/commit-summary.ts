import { isClipPath, isMeshPath, isModelPath } from '../../shared/models/model-files';
import { isImagePath } from '../../shared/texture-settings';
import type { ChangedFile } from '../../shared/version-control';

/** Leave at least half the prompt for excerpts, even for an import of thousands of assets. */
export const MAX_SUMMARY = 4000;
const MAX_SAMPLES = 8;
const SOURCE = /\.(?:[cm]?[jt]sx?|css|html|vue|frag|vert|glsl|wgsl)$/i;
const SKIP_SAMPLE = /(?:^|\/)(?:\.env|credentials|secrets?|[^/]*\.min\.)/i;

function kindOf(path: string): string {
  if (/\.meta(?:\.|$)|(?:^|\/)(?:package-lock\.json|[^/]+\.lock)$/i.test(path)) return 'metadata';
  if (SOURCE.test(path)) return 'source';
  if (/\.(?:md|txt)$/i.test(path)) return 'text';
  if (isImagePath(path) || /\.(?:svg|gif|bmp|tiff?)$/i.test(path)) return 'images';
  if (isMeshPath(path)) return 'meshes';
  if (isClipPath(path)) return 'animations';
  if (isModelPath(path) || /\.(?:fbx|obj|blend|dae|stl)$/i.test(path)) return 'models';
  const json = /\.(scene|prefab|material|animgraph|sprite|postprocessing)\.json$/i.exec(path);
  if (json) return json[1]!.toLowerCase();
  return /\.json$/i.test(path) ? 'JSON' : 'other';
}

interface Group {
  count: number;
  folders: Map<string, { count: number; examples: string[] }>;
}

/** Count every file. Only a few representative paths and small source files need more detail. */
export function summarizeFiles(files: ChangedFile[]): {
  summary: string;
  candidates: ChangedFile[];
} {
  const groups = new Map<string, Group>();
  const source: ChangedFile[] = [];
  const text: ChangedFile[] = [];
  for (const file of files) {
    const { path, status } = file;
    const kind = kindOf(path);
    const key = `${status} ${kind}`;
    const group: Group = groups.get(key) ?? { count: 0, folders: new Map() };
    group.count++;
    groups.set(key, group);
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    let entry = group.folders.get(folder);
    if (!entry) {
      entry = { count: 0, examples: [] };
      group.folders.set(folder, entry);
    }
    entry.count++;
    if (entry.examples.length < 3) entry.examples.push(path.slice(folder.length));

    if (status === 'deleted' || path.length > 256 || SKIP_SAMPLE.test(path)) continue;
    if (kind === 'source' && source.length < MAX_SAMPLES) source.push(file);
    if (kind === 'text' && text.length < MAX_SAMPLES) text.push(file);
  }

  const totals = Array.from(groups, ([key, group]) => `${key}: ${group.count}`);
  const lines = [`${files.length} selected files`, totals.join(', ')];
  for (const [key, { folders }] of groups) {
    if (key.endsWith(' metadata') && groups.size > 1) continue;
    const largest = [...folders].sort((a, b) => b[1].count - a[1].count).slice(0, 3);
    for (const [folder, { count, examples }] of largest) {
      const names = examples.map((name) => JSON.stringify(name.slice(-100))).join(', ');
      const where = folder ? ` in ${JSON.stringify(folder.slice(-120))}` : '';
      const rest = count > examples.length ? ` (+${count - examples.length} more)` : '';
      lines.push(`${key}${where} ${names}${rest}`);
    }
  }
  return {
    summary: lines.join('\n').slice(0, MAX_SUMMARY / 2),
    candidates: [...source, ...text].slice(0, MAX_SAMPLES),
  };
}
