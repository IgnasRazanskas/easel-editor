import { clipTiming, type ClipTiming } from '../../../shared/models/clip-timing';

/** The animation clip that is selected in the Project panel, and the moment of it that is shown. */
export class OpenClip {
  /** Undefined while the file is read, and null if that is not possible. */
  timing: ClipTiming | null | undefined;
  /** In seconds. */
  time = 0;
  /** Draws the pose at the time. */
  onMoved: () => void = () => undefined;
  /** Shows the time and the timing in the fields, which are made again and again. */
  onChanged: () => void = () => undefined;

  private path = '';
  private url = '';

  /** Reads a clip, unless it is open already. A new version of it stays at the same time. */
  open(path: string, url: string): void {
    if (path !== this.path) {
      this.timing = undefined;
      this.time = 0;
    }
    this.path = path;
    if (url === this.url) return;
    this.url = url;
    void this.read(url);
  }

  moveTo(time: number): void {
    this.time = Math.max(0, Math.min(this.timing?.duration ?? 0, time));
    this.onMoved();
    this.onChanged();
  }

  private async read(url: string): Promise<void> {
    let timing: ClipTiming | null = null;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Cannot open ${url}`);
      timing = await clipTiming(new Uint8Array(await response.arrayBuffer()));
    } catch (error) {
      console.warn('Cannot read the clip', error);
    }
    if (url !== this.url) return; // another one was opened
    this.timing = timing;
    this.moveTo(this.time);
  }
}
