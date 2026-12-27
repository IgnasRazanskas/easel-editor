import { readLivePicture, type LivePictureReport } from './live-picture';
import { isRecord } from './records';

/**
 * What the editor and the game of Play in Editor tell each other, so the Hierarchy and the Inspector
 * can show the running game. The editor asks, and gets what is different from the last time.
 */

/** The mesh of what a script made, which has no file. `read-objects.js` of the game says it too. */
export const MADE_BY_SCRIPT = 'script:mesh';

/** An object like those in a scene file, with the values that it has now. */
export interface LiveObject {
  id: string;
  name: string;
  /** The id of the object that it is in, or null for one at the top. */
  parent: string | null;
  components: Record<string, unknown>[];
  [key: string]: unknown;
}

/** The objects in one object, or at the top, in their order. */
export interface LiveOrder {
  parent: string | null;
  children: string[];
}

/** What is different in a component. */
export interface ComponentEdit {
  /** The component is a new one, so what is not in `set` has its default. */
  isNew?: true;
  /** The new values. In a transform, null stands for each number that stays as it is. */
  set?: Record<string, unknown>;
  /** The fields that have their default again. */
  unset?: string[];
  /** The same for the attributes of a script. */
  attributes?: { set?: Record<string, unknown>; unset?: string[] };
}

/** What is different in an object. What is left out stays as it is in the game. */
export interface ObjectEdit {
  id: string;
  name?: string;
  enabled?: boolean;
  tags?: string[];
  /** Null means like the object that it is in. */
  static?: boolean | null;
  parent?: string | null;
  /** By their type. Null stands for one that was removed. */
  components?: Record<string, ComponentEdit | null>;
  /** The types of all components, if they are in another order. */
  order?: string[];
}

/** What the user did since the last request. */
export interface LiveEdits {
  /** New objects, parents before what is in them. */
  added?: LiveObject[];
  /** The ids of deleted objects, also of what was in them. */
  removed?: string[];
  changed?: ObjectEdit[];
  orders?: LiveOrder[];
  /** Materials and post-processing profiles, which are not written to their files. */
  assets?: { path: string; contents: unknown }[];
}

export interface LiveRequest {
  /** The ids of the objects whose values are wanted. Of others, only what the Hierarchy shows. */
  watch: string[];
  edits?: LiveEdits;
  /** Objects to send again, as something newer kept the editor from using what it got. Null for the top. */
  resend?: (string | null)[];
  /** The scripts of the project by their name, sent once. */
  schemas?: Record<string, unknown>;
}

export interface LiveReply {
  /** Of the scene. */
  name: string;
  /** New ones and those that are not the same as before, parents before what is in them. */
  objects: LiveObject[];
  orders: LiveOrder[];
  removed: string[];
  /** How long the game was busy with it, in milliseconds. */
  cost: number;
}

/** What comes from the game. The first message of a game that has started has nothing else in it. */
export interface LiveMessage {
  /** Another one after each start. Requests have to name it. */
  session: string;
  reply?: LiveReply;
  /** What the Scene view has to know of the picture that the game draws for it. */
  picture?: LivePictureReport;
}

/**
 * Reads what a page says to be a {@link LiveMessage}. Scripts of the game can send anything, so only
 * what has the right form is kept.
 */
export function readLiveMessage(value: unknown): LiveMessage | null {
  if (!isRecord(value) || typeof value['session'] !== 'string') return null;
  const { session, reply, picture } = value;
  if (picture !== undefined) {
    const report = readLivePicture(picture);
    return report && { session, picture: report };
  }
  if (reply === undefined) return { session };
  if (!isRecord(reply)) return null;
  const { name, objects, orders, removed, cost } = reply;
  return {
    session,
    reply: {
      name: typeof name === 'string' ? name : '',
      objects: list(objects).filter(isLiveObject),
      orders: list(orders).flatMap((order) => {
        if (!isRecord(order) || !isIdOrNull(order['parent'])) return [];
        return [{ parent: order['parent'], children: list(order['children']).filter(isId) }];
      }),
      removed: list(removed).filter(isId),
      cost: typeof cost === 'number' && cost >= 0 ? cost : 0,
    },
  };
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isIdOrNull = (value: unknown): value is string | null => value === null || isId(value);

function isLiveObject(value: unknown): value is LiveObject {
  if (!isRecord(value) || !isId(value['id']) || typeof value['name'] !== 'string') return false;
  return isIdOrNull(value['parent']) && list(value['components']).every(isRecord);
}

/** The editor makes these itself, so this only tells them from something else entirely. */
export function isLiveRequest(value: unknown): value is LiveRequest {
  return isRecord(value) && Array.isArray(value['watch']);
}
