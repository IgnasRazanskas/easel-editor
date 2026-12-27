import { isRecord } from './records';

/*
 * What the Scene view and the game of Play in Editor tell each other. The game draws the picture of the
 * Scene view too, seen from the camera of the editor, and the editor only draws what lies over it.
 */

type Numbers3 = [number, number, number];

export interface LiveCamera {
  position: Numbers3;
  /** As a quaternion. */
  rotation: [number, number, number, number];
  fov: number;
  near: number;
  far: number;
  /** Half of the height that it sees without perspective, or null with perspective. */
  orthoHeight: number | null;
}

/** What the Scene view looks like now. */
export interface LiveLook {
  camera: LiveCamera;
  /** From where to where the ground grid fades out, or null without one. */
  grid: [number, number] | null;
  /** Whether it has the post-processing of a camera of the game. */
  effects: boolean;
  /** The ids of the selected objects, which get an outline. */
  selection: string[];
  /** The ids of the objects whose places the editor has to know in every frame. */
  follow: string[];
}

/** In CSS pixels from the top left of the picture. */
export type LiveQuestion =
  /** Whose meshes can be seen in a rectangle: x, y, width and height. */
  | { kind: 'pick'; rect: [number, number, number, number] }
  /** What can be seen at a point, as a place in the world. */
  | { kind: 'point'; at: [number, number] }
  /** How much room objects take, with what is in them. */
  | { kind: 'bounds'; ids: string[] };

export interface LivePictureRequest {
  /** What is different from the last time. */
  look?: Partial<LiveLook>;
  /** Each with a number for its answer. */
  questions?: (LiveQuestion & { number: number })[];
}

/** Where an object is in the one that it is in: position, rotation as a quaternion, and scale. */
export type LivePlace = [id: string, ...numbers: number[]];

export interface LiveAnswer {
  number: number;
  ids?: string[];
  point?: Numbers3;
  bounds?: { center: Numbers3; radius: number };
}

export interface LivePictureReport {
  /** The objects that moved since the last frame, parents before what is in them. */
  moved: LivePlace[];
  answers: LiveAnswer[];
}

/** Position, rotation and scale. */
const PLACE_NUMBERS = 10;

/** Reads what a page says to be a {@link LivePictureReport}, as scripts of the game can send anything. */
export function readLivePicture(value: unknown): LivePictureReport | null {
  if (!isRecord(value)) return null;
  return {
    moved: list(value['moved']).filter(isPlace),
    answers: list(value['answers']).flatMap((answer) => {
      if (!isRecord(answer) || !isNumber(answer['number'])) return [];
      const { number, ids, point, bounds } = answer;
      return [
        {
          number,
          ...(Array.isArray(ids) ? { ids: ids.filter((id) => typeof id === 'string') } : {}),
          ...(isPoint(point) ? { point } : {}),
          ...(isRecord(bounds) && isPoint(bounds['center']) && isNumber(bounds['radius'])
            ? { bounds: { center: bounds['center'], radius: bounds['radius'] } }
            : {}),
        },
      ];
    }),
  };
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isNumber = (value: unknown): value is number => Number.isFinite(value);

function isPoint(value: unknown): value is Numbers3 {
  return Array.isArray(value) && value.length === 3 && value.every(isNumber);
}

function isPlace(value: unknown): value is LivePlace {
  if (!Array.isArray(value) || value.length !== PLACE_NUMBERS + 1) return false;
  const [id, ...numbers] = value as unknown[];
  return typeof id === 'string' && numbers.every(isNumber);
}

/** The editor makes these itself, so this only tells them from something else entirely. */
export function isLivePictureRequest(value: unknown): value is LivePictureRequest {
  return isRecord(value);
}
