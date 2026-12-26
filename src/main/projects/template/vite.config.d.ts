import type { Stats } from 'node:fs';
import type { Plugin } from 'vite';
export const unwatched: (string | ((path: string, stats?: Stats) => boolean))[];
export function gameScripts(): Plugin;
