import { expect, it } from 'vitest';
import {
  developmentVersion,
  isNewerEasel,
  PROJECT_FORMAT,
  questionAboutNewer,
} from './easel-version';

const release = (version: string) => ({ version, date: '', notes: '' });

it('places an Easel from source between the releases', () => {
  expect(developmentVersion('0.1.0', [])).toBe('0.1.0-dev');
  expect(developmentVersion('0.2.0', [release('0.1.0')])).toBe('0.2.0-dev');
  expect(developmentVersion('0.1.0', [release('0.1.0')])).toBe('0.1.1-dev');

  const isNewer = (version: string, running: string) =>
    isNewerEasel({ version, format: PROJECT_FORMAT }, running);
  expect(isNewer('0.1.0-dev', '0.1.0')).toBe(false);
  expect(isNewer('0.1.0', '0.1.0-dev')).toBe(false);
  expect(isNewer('0.1.1-dev', '0.1.0')).toBe(true);
  expect(isNewer('0.1.1', '0.1.0-dev')).toBe(true);
  expect(isNewer('0.1.1-dev', '0.2.0')).toBe(false);
});

it('lets a newer project be opened, unless its files cannot be read', () => {
  const ask = (format: number) =>
    questionAboutNewer('Rocket', { version: '0.3.0', format }, '0.1.0');
  expect(ask(PROJECT_FORMAT).answers).toEqual(['download', 'open', 'cancel']);
  expect(ask(PROJECT_FORMAT + 1).answers).toEqual(['download', 'cancel']);
  expect(isNewerEasel({ version: '0.1.0', format: PROJECT_FORMAT + 1 }, '0.1.0')).toBe(true);
});
