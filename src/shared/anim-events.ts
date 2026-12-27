import { asRecord, moveKeys, pruneKeys, sortKeys } from './records';

/** Where the events of clips are kept, as a path below `public` so the game can load it. */
export const ANIM_EVENTS_FILE = 'anim-events.json';

const ANIM_EVENTS_FORMAT = 'easel-anim-events';
const ANIM_EVENTS_VERSION = 1;

/** Something that happens in a clip, which scripts react to: `entity.anim.on('footstep', …)`. */
export interface AnimEvent {
  /** Where it is in the clip, in seconds. */
  time: number;
  name: string;
}

/** The events of clips in the order of their times, by the path of the clip below `public`. */
export type AnimEventsByPath = Record<string, AnimEvent[]>;

/** Says why an event cannot have this name, or null if it can. */
export function eventNameProblem(name: string): string | null {
  if (name.trim() === '') return 'An event needs a name.';
  return /^(?:set|set_.*|remove|beforeremove)$/.test(name)
    ? `An event cannot be named ${name}, which the engine uses.`
    : null;
}

/** Replaces the events of a clip. A clip without any is left out. */
export function setAnimEvents(
  events: Readonly<AnimEventsByPath>,
  path: string,
  list: readonly AnimEvent[],
): AnimEventsByPath {
  const others = pruneKeys(events, (other) => other !== path);
  return list.length === 0 ? others : { ...others, [path]: inOrder(list) };
}

/** Reads the file. What is not valid is left out, so a mistake in it does not break the project. */
export function parseAnimEvents(text: string): AnimEventsByPath {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {};
  }
  const result: AnimEventsByPath = {};
  for (const [path, list] of Object.entries(asRecord(asRecord(data)['clips']))) {
    if (!Array.isArray(list)) continue;
    const events = list.flatMap((value): AnimEvent[] => {
      const { time, name } = asRecord(value);
      const isValid =
        typeof time === 'number' &&
        time >= 0 &&
        typeof name === 'string' &&
        !eventNameProblem(name);
      return isValid ? [{ time, name }] : [];
    });
    if (events.length > 0) result[path] = inOrder(events);
  }
  return result;
}

/** The contents of the file, with the paths sorted so that changes are small. */
export function animEventsToJson(events: Readonly<AnimEventsByPath>): string {
  const data = {
    format: ANIM_EVENTS_FORMAT,
    version: ANIM_EVENTS_VERSION,
    clips: sortKeys(events),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

export const moveAnimEvents = moveKeys<AnimEvent[]>;
export const pruneAnimEvents = pruneKeys<AnimEvent[]>;

/** Events at the same time stay in their order. */
function inOrder(events: readonly AnimEvent[]): AnimEvent[] {
  return events
    .map(({ time, name }) => ({ time: Number(time.toFixed(4)), name }))
    .sort((a, b) => a.time - b.time);
}
