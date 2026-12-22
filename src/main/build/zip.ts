// Just enough of the zip format for a web build: deflated files with UTF-8 names, without ZIP64.
import { open, readFile, rename, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { crc32, deflateRaw } from 'node:zlib';

const deflate = promisify(deflateRaw);
const UTF8_NAMES = 0x0800;
const VERSION = 20;
const MAX_FILES = 0xfffe;
const MAX_BYTES = 0xfffffffe;

export interface ZipEntry {
  /** Path in the zip, with forward slashes. */
  name: string;
  /** Where the file is on disk. */
  file: string;
}

/**
 * Writes a zip file. One that is there already is only replaced once the new one is complete.
 * @returns The size of the zip file.
 */
export async function writeZip(path: string, entries: readonly ZipEntry[]): Promise<number> {
  if (entries.length > MAX_FILES) throw new Error('A zip file cannot hold this many files.');
  const partial = `${path}.partial`;
  const output = await open(partial, 'w');
  let offset = 0;
  const write = async (data: Buffer): Promise<void> => {
    if (offset + data.length > MAX_BYTES) throw new Error('A zip file cannot be 4 GB or larger.');
    await output.writeFile(data);
    offset += data.length;
  };
  try {
    const directory: Buffer[] = [];
    const [time, date] = dosTime(new Date());
    for (const { name, file } of entries) {
      const data = await readFile(file);
      const compressed = await deflate(data);
      const isSmaller = compressed.length < data.length;
      const stored = isSmaller ? compressed : data;
      const path = Buffer.from(name, 'utf8');
      // The part that the local header and the central directory share.
      const common = Buffer.alloc(26);
      common.writeUInt16LE(VERSION, 0);
      common.writeUInt16LE(UTF8_NAMES, 2);
      common.writeUInt16LE(isSmaller ? 8 : 0, 4);
      common.writeUInt16LE(time, 6);
      common.writeUInt16LE(date, 8);
      common.writeUInt32LE(crc32(data), 10);
      common.writeUInt32LE(stored.length, 14);
      common.writeUInt32LE(data.length, 18);
      common.writeUInt16LE(path.length, 22);

      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(VERSION, 4);
      common.copy(central, 6);
      central.writeUInt32LE(offset, 42);
      directory.push(central, path);

      const signature = Buffer.alloc(4);
      signature.writeUInt32LE(0x04034b50, 0);
      await write(Buffer.concat([signature, common, path]));
      await write(stored);
    }
    const start = offset;
    const central = Buffer.concat(directory);
    await write(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(central.length, 12);
    end.writeUInt32LE(start, 16);
    await write(end);
    await output.close();
    await rename(partial, path);
    return offset;
  } catch (error) {
    await output.close().catch(() => {});
    await rm(partial, { force: true });
    throw error;
  }
}

/** The time and date as MS-DOS had them, which is what zip files use. */
function dosTime(now: Date): [number, number] {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  return [time, date];
}
