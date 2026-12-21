type Triple = [number, number, number];
type Locks = [boolean, boolean, boolean];

export type ColliderSettings = {
  shape: 'box' | 'sphere' | 'capsule' | 'cylinder' | 'cone' | 'convex-hull' | 'triangle-mesh';
  size: Triple;
  radius: number;
  height: number;
  offset: Triple;
  friction: number;
  bounciness: number;
  density: number;
  groups: number;
  mask: number;
  trigger: boolean;
};

export type RigidbodySettings = {
  bodyType: 'static' | 'dynamic' | 'kinematic';
  mass: number;
  linearDamping: number;
  angularDamping: number;
  gravityScale: number;
  lockPosition: Locks;
  lockRotation: Locks;
  ccd: boolean;
};

export function colliderSettings(data?: object): ColliderSettings;
export function rigidbodySettings(data?: object): RigidbodySettings;

export type JointSettings = {
  jointType: 'fixed' | 'hinge' | 'slider' | 'ball' | 'spring';
  connectedBody: string | null;
  anchor: Triple;
  connectedAnchor: Triple;
  axis: Triple;
  restLength: number;
  stiffness: number;
  damping: number;
  collide: boolean;
};
export function jointSettings(data?: object): JointSettings;

export const characterCollider: { shape: 'capsule' };
export type CharacterSettings = {
  skinWidth: number;
  slide: boolean;
  maxSlope: number;
  slideSlope: number;
  stepHeight: number;
  stepWidth: number;
  snapToGround: number;
  gravityScale: number;
};
export function characterSettings(data?: object): CharacterSettings;
