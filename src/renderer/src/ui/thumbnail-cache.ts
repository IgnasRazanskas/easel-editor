import { assetUrl } from '../../../shared/asset-url';
import { isFontPath } from '../../../shared/font-settings';
import { isImagePath } from '../../../shared/texture-settings';
import type { ProjectLibrary } from '../core/project-library';

/** Record every input, including a missing file which may appear on the next scan. */
export class ThumbnailSource {
  private readonly checks: (() => boolean)[] = [];

  constructor(readonly library: ProjectLibrary) {}

  track<T>(read: () => T): T {
    const value = read();
    this.checks.push(() => read() === value);
    return value;
  }

  url = (path: string): string => {
    const version = this.track(() => this.library.fileVersion(path));
    if (isImagePath(path)) this.track(() => JSON.stringify(this.library.textureSettings[path]));
    if (isFontPath(path)) this.track(() => JSON.stringify(this.library.fontSettings[path]));
    if (!version) throw new Error('Missing asset ' + path);
    return assetUrl(path, version);
  };

  current(): boolean {
    return this.checks.every((check) => check());
  }
}

interface Preview {
  source: ThumbnailSource;
  image: string | null;
}

/** The panel generates one picture at a time. Cache small images and failed attempts alike. */
export class ThumbnailCache {
  private readonly entries = new Map<string, Preview>();

  constructor(private readonly library: ProjectLibrary) {}

  get(key: string): string | null | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (!entry.source.current()) return undefined;
    this.entries.set(key, entry);
    return entry.image;
  }

  async generate(
    key: string,
    draw: (source: ThumbnailSource) => Promise<string | null>,
  ): Promise<void> {
    const source = new ThumbnailSource(this.library);
    const image = await draw(source).catch(() => null);
    if (!source.current()) return;
    this.entries.set(key, { source, image });
    if (this.entries.size > 256) this.entries.delete(this.entries.keys().next().value!);
  }
}
