import { KEY_A, KEY_D, KEY_S, KEY_SHIFT, KEY_SPACE, KEY_W, Script, Vec3 } from 'playcanvas';
import { game } from '../ui/game.js';

/**
 * Walks, runs and jumps with the keyboard, and looks around with the mouse. It belongs on an
 * object with a Character Controller that has the camera in it.
 */
export class FirstPerson extends Script {
  static scriptName = 'first-person';

  /**
   * Metres per second.
   *
   * @attribute
   * @range [0, 20]
   */
  speed = 5;

  /**
   * Metres per second while Shift is held.
   *
   * @attribute
   * @range [0, 40]
   */
  runSpeed = 8;

  /**
   * How fast a jump starts, in metres per second. Zero for no jumping.
   *
   * @attribute
   * @range [0, 20]
   */
  jumpSpeed = 5;

  /**
   * Degrees to turn for each pixel that the mouse moves.
   *
   * @attribute
   * @range [0.01, 1]
   */
  sensitivity = 0.1;

  yaw = 0;
  pitch = 0;
  wasPlaying = false;
  direction = new Vec3();

  initialize() {
    this.camera = this.entity.findComponent('camera').entity;
    const canvas = this.app.graphicsDevice.canvas;
    const isLocked = () => document.pointerLockElement === canvas;
    this.lock = () => {
      // Browsers refuse it for a moment after Esc. The next click tries again.
      if (game.playing && !isLocked()) canvas.requestPointerLock()?.catch(() => {});
    };
    const look = (event) => {
      if (!isLocked()) return;
      this.yaw -= event.movementX * this.sensitivity;
      this.pitch -= event.movementY * this.sensitivity;
      this.pitch = Math.max(-89, Math.min(89, this.pitch));
    };
    // Esc unlocks the mouse, which shows the menu.
    const unlock = () => {
      if (!isLocked()) game.playing = false;
    };
    canvas.addEventListener('click', this.lock);
    document.addEventListener('mousemove', look);
    document.addEventListener('pointerlockchange', unlock);
    this.once('destroy', () => {
      canvas.removeEventListener('click', this.lock);
      document.removeEventListener('mousemove', look);
      document.removeEventListener('pointerlockchange', unlock);
      if (isLocked()) document.exitPointerLock();
    });
  }

  update(dt) {
    if (game.playing && !this.wasPlaying) this.lock();
    this.wasPlaying = game.playing;
    if (!game.playing) return;

    this.camera.setLocalEulerAngles(this.pitch, this.yaw, 0);
    const { keyboard } = this.app;
    const axis = (more, less) =>
      Number(keyboard.isPressed(more)) - Number(keyboard.isPressed(less));
    const forward = axis(KEY_W, KEY_S);
    const right = axis(KEY_D, KEY_A);
    const angle = (this.yaw * Math.PI) / 180;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    // Along the ground, wherever the camera looks, and not faster diagonally.
    this.direction.set(right * cos - forward * sin, 0, -right * sin - forward * cos).normalize();
    const speed = keyboard.isPressed(KEY_SHIFT) ? this.runSpeed : this.speed;

    const { character } = this.entity.physics;
    character.move(this.direction.mulScalar(speed * dt));
    if (this.jumpSpeed > 0 && keyboard.wasPressed(KEY_SPACE)) character.jump(this.jumpSpeed);
  }
}
