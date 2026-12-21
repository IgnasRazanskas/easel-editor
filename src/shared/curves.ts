/** PlayCanvas distinguishes a CurveSet by its nested keys, even for one channel. */
export type CurveData = { type: number; keys: number[] | number[][] };

export function isCurveSet(keys: CurveData['keys']): keys is number[][] {
  return Array.isArray(keys[0]);
}

function validKeys(keys: unknown): keys is number[] {
  if (!Array.isArray(keys) || keys.length % 2 !== 0 || !keys.every(Number.isFinite)) return false;
  for (let i = 0; i < keys.length; i += 2) {
    if (keys[i] < 0 || keys[i] > 1 || (i > 0 && keys[i] <= keys[i - 2])) return false;
  }
  return true;
}

/** Unreadable script defaults stay in the script. Empty curves are valid and evaluate to zero. */
export function readCurve(value: unknown): CurveData | undefined {
  if (!value || typeof value !== 'object' || !('keys' in value)) return undefined;
  const { keys } = value;
  const type = 'type' in value ? value.type : 1;
  if (typeof type !== 'number' || ![0, 1, 4, 5].includes(type)) return undefined;
  if (validKeys(keys) || (Array.isArray(keys) && keys.length && keys.every(validKeys))) {
    return { type, keys };
  }
  return undefined;
}
