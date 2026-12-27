import type { AnimTrack, Entity } from 'playcanvas';
import { findSkeleton } from '../../../main/projects/template/src/easel/load-assets.js';

/**
 * Lets a clip move what is below an entity that has no animation yet.
 * @returns Puts everything where it is at a time of the clip, in seconds.
 */
export function posesOf(entity: Entity, track: AnimTrack): (time: number) => void {
  // Meshes with bones follow the objects with the names of these.
  for (const render of entity.findComponents('render')) {
    const bones = render.meshInstances.flatMap(({ mesh }) => mesh?.skin?.boneNames ?? []);
    if (bones.length > 0) render.rootBone = findSkeleton(render.entity, bones);
  }
  entity.addComponent('anim', { activate: true });
  const anim = entity.anim!;
  anim.assignAnimation('Clip', track);
  anim.update(0); // goes from the start of the graph to the state with the clip
  return (time) => {
    anim.baseLayer!.activeStateCurrentTime = Math.max(0, Math.min(track.duration, time));
    anim.update(0);
  };
}
