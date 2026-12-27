import type {
  LiveAnswer,
  LiveLook,
  LivePictureReport,
  LivePictureRequest,
  LivePlace,
  LiveQuestion,
} from '../../../shared/live-picture';
import { Emitter } from '../core/events';
import type { Vec3 } from '../core/math';
import type { Rect } from './marquee';

/**
 * The picture that the game of Play in Editor draws of itself for the Scene view, which then only draws
 * what lies over it. Everything about what can be seen in the picture is asked from the game.
 */
export class GamePicture {
  /** Emitted with the objects that {@link LiveLook.follow} is about, whenever they moved in the game. */
  readonly events = new Emitter<{ moved: readonly LivePlace[] }>();
  private session: string | null = null;
  /** What the game knows, as text by the name of the field. */
  private readonly known = new Map<string, string>();
  private readonly questions = new Map<number, (answer: Partial<LiveAnswer>) => void>();
  private lastNumber = 0;

  /**
   * @param send Tells the running game something.
   * @param isChanging Whether the user changed an object and the game did not take that over yet, so
   *   what it says of the object is from before.
   */
  constructor(
    private readonly send: (session: string, request: LivePictureRequest) => void,
    readonly isChanging: (id: string) => boolean,
  ) {}

  /** Call it when a game has started, also when it started over. */
  start(session: string): void {
    this.stop();
    this.session = session;
  }

  /** Call it when the game is over. What was asked is answered with nothing. */
  stop(): void {
    this.session = null;
    this.known.clear();
    const waiting = [...this.questions.values()];
    this.questions.clear();
    for (const answer of waiting) answer({});
  }

  receive({ moved, answers }: LivePictureReport): void {
    if (moved.length > 0) this.events.emit('moved', moved);
    for (const answer of answers) {
      this.questions.get(answer.number)?.(answer);
      this.questions.delete(answer.number);
    }
  }

  /** Call it before every frame. Only what is different from the last time is sent. */
  show(look: LiveLook): void {
    if (this.session === null) return;
    const news = Object.entries(look).filter(([field, value]) => {
      const text = JSON.stringify(value);
      if (this.known.get(field) === text) return false;
      this.known.set(field, text);
      return true;
    });
    if (news.length > 0) this.send(this.session, { look: Object.fromEntries(news) });
  }

  /** The ids of the objects that can be seen in a rectangle. */
  async pick({ x, y, width, height }: Rect): Promise<string[]> {
    const { ids } = await this.ask({ kind: 'pick', rect: [x, y, width, height] });
    return ids ?? [];
  }

  /** The place in the world that can be seen at a point, or null if nothing is there. */
  async pointAt(x: number, y: number): Promise<Vec3 | null> {
    const { point } = await this.ask({ kind: 'point', at: [x, y] });
    return point ?? null;
  }

  /** The ball around some objects with everything in them, or null if the game does not have them. */
  async boundsOf(ids: string[]): Promise<{ center: Vec3; radius: number } | null> {
    const { bounds } = await this.ask({ kind: 'bounds', ids });
    return bounds ?? null;
  }

  private ask(question: LiveQuestion): Promise<Partial<LiveAnswer>> {
    const { session } = this;
    if (session === null) return Promise.resolve({});
    const number = ++this.lastNumber;
    return new Promise((resolve) => {
      this.questions.set(number, resolve);
      this.send(session, { questions: [{ ...question, number }] });
    });
  }
}
