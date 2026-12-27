/**
 * What the editor and the game of Play in Editor tell each other, so the Hierarchy and the Inspector
 * can show the running game. The editor asks, and gets what is different from the last time.
 */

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

/** What comes from the game. The first message of a game that has started has no reply in it. */
export interface LiveMessage {
  /** Another one after each start. Requests have to name it. */
  session: string;
  reply?: LiveReply;
}
