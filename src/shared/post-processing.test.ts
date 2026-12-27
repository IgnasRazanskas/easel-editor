import { describe, expect, it } from 'vitest';
import { postProcessingSettings } from '../main/projects/template/src/easel/post-processing-settings.js';
import {
  DEFAULT_POST_PROCESSING,
  isPostProcessingPath,
  parsePostProcessing,
  postProcessingToJson,
} from './post-processing';

const file = (fields: object): string =>
  JSON.stringify({ format: 'easel-post-processing', version: 1, ...fields });

describe('post-processing profiles', () => {
  it('hold only what differs from the defaults', () => {
    expect(JSON.parse(postProcessingToJson(DEFAULT_POST_PROCESSING))).toEqual({
      format: 'easel-post-processing',
      version: 1,
    });
    const settings = postProcessingSettings({
      bloom: { enabled: true, intensity: 0.5 },
      vignette: { color: [1, 0, 0] },
    });
    const text = postProcessingToJson(settings);
    expect(JSON.parse(text)).toEqual({
      format: 'easel-post-processing',
      version: 1,
      bloom: { enabled: true, intensity: 0.5 },
      vignette: { color: [1, 0, 0] },
    });
    expect(parsePostProcessing(text)).toEqual(settings);
  });

  it('say what is wrong with them', () => {
    expect(() => parsePostProcessing('{')).toThrow(/Not valid JSON/);
    expect(() => parsePostProcessing('{}')).toThrow(/Not an Easel post-processing profile/);
    expect(() => parsePostProcessing(file({ version: 2 }))).toThrow(/version 2/);
    expect(() => parsePostProcessing(file({ bloom: true }))).toThrow('bloom must be an object');
    expect(() => parsePostProcessing(file({ bloom: { enabled: 1 } }))).toThrow(
      'bloom.enabled must be true or false',
    );
    expect(() => parsePostProcessing(file({ bloom: { intensity: 2 } }))).toThrow(
      'bloom.intensity must be a number from 0 to 1',
    );
    expect(() => parsePostProcessing(file({ vignette: { color: [1, 1] } }))).toThrow(
      'vignette.color must be a list of 3 numbers from 0 to 1',
    );
  });

  it('are forgiving in the game', () => {
    const { bloom, depthOfField } = postProcessingSettings({
      bloom: { enabled: true, intensity: 7, threshold: 'high' },
      depthOfField: { nearBlur: 0 },
    });
    expect(bloom).toEqual({ enabled: true, intensity: 1, threshold: 1, size: 7 });
    expect(depthOfField).toMatchObject({ enabled: false, nearBlur: true });
  });

  it('are known by the names of their files', () => {
    expect(isPostProcessingPath('looks/Night.postprocessing.json')).toBe(true);
    expect(isPostProcessingPath('looks/Night.json')).toBe(false);
  });
});
