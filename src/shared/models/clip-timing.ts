import { accessorBytes, ModelError, readModel } from './gltf';

/** How long an animation clip is, in seconds, and how many frames per second it was made with. */
export interface ClipTiming {
  duration: number;
  frameRate: number;
}

/** What clips are made with, the more usual ones first where one divides another. */
const FRAME_RATES = [30, 24, 25, 60, 50, 120];
const FLOAT = 5126;
/** In frames, for times that were rounded. */
const TOLERANCE = 0.01;

/**
 * Reads a `.anim.glb` file. Such a file does not say its frame rate, so this is the one at which every
 * key of the clip is on a frame, or 30 if there is none.
 */
export async function clipTiming(bytes: Uint8Array): Promise<ClipTiming> {
  const model = await readModel(bytes, (path) =>
    Promise.reject(new ModelError(`It needs ${path}, which a clip cannot have.`)),
  );
  const [animation] = model.json.animations ?? [];
  if (!animation) throw new ModelError('It has no animation.');
  const times = new Set<number>();
  for (const input of new Set(animation.samplers.map((sampler) => sampler.input))) {
    if (model.json.accessors?.[input]?.componentType !== FLOAT) continue;
    const { buffer, byteOffset, byteLength } = accessorBytes(model, input);
    const view = new DataView(buffer, byteOffset, byteLength);
    for (let i = 0; i < byteLength; i += 4) times.add(view.getFloat32(i, true));
  }
  let duration = 0;
  for (const time of times) duration = Math.max(duration, time);
  const isOnFrame = (frame: number): boolean => Math.abs(frame - Math.round(frame)) < TOLERANCE;
  const fits = (rate: number): boolean => [...times].every((time) => isOnFrame(time * rate));
  return { duration, frameRate: FRAME_RATES.find(fits) ?? 30 };
}
