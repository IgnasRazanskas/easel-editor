import type { AppBase } from 'playcanvas';
import type { PostProcessingChange, PostProcessingSettings } from './post-processing-settings.js';

/** The post-processing effects of one camera, also of one without a profile. */
export interface PostProcessing {
  /** False hides the effects of this camera. */
  enabled: boolean;
  /** What is in the file of the profile, or null without one. */
  readonly profile: object | null;
  /** A copy of all settings as they are now. */
  readonly settings: PostProcessingSettings;
  /** The id of the last layer that gets the effects. It is that of UI in the world. */
  lastLayer: number;
  /** Changes some settings, only for this camera. */
  set(change: PostProcessingChange): void;
  /**
   * Shows the profile of a file, or none with null. Without anything, it shows again the one it has,
   * without what {@link set} changed.
   */
  use(profile?: object | null): void;
}

/** For whoever draws a camera on their own, which the editor does. */
export interface ManualPostProcessing extends PostProcessing {
  isManual: boolean;
  /** Call it before the camera is drawn, and {@link finish} after that. */
  prepare(): void;
  finish(): void;
}

/** Shows a profile that changed on all cameras that have it. */
export function replaceProfile(app: AppBase, before: object, after: object): void;

declare module 'playcanvas' {
  interface CameraComponent {
    readonly postProcessing: PostProcessing;
  }
  interface AppBase {
    /** `enabled = false` hides the effects of all cameras. */
    readonly postProcessing: { enabled: boolean };
  }
}
