import { rename } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

/** Renames a file or folder. On Windows, a virus scanner can hold on to new files for a moment. */
export async function move(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (attempt === 6) throw error;
      await wait(attempt * 50);
    }
  }
}
