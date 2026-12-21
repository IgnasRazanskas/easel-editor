import { Script, Vec3 } from 'playcanvas';
import { game } from '../ui/game.js';

/** Keeps turning the object it is on. Change its attributes in the Inspector. */
export class Rotate extends Script {
  static scriptName = 'rotate';

  /**
   * Degrees per second.
   *
   * @attribute
   * @range [-360, 360]
   * @step 1
   */
  speed = 45;

  /**
   * The direction to turn around.
   *
   * @attribute
   */
  axis = new Vec3(0, 1, 0);

  update(dt) {
    if (!game.playing) return;
    const angle = this.speed * dt;
    this.entity.rotateLocal(this.axis.x * angle, this.axis.y * angle, this.axis.z * angle);
    game.turns += Math.abs(angle) / 360;
  }
}
