import { expect, it } from 'vitest';
import { packageInLink } from './package-site';

it('finds the repository in a link of the website, and in no other', () => {
  const add = (repository: string): string => `?add=${encodeURIComponent(repository)}`;
  const repository = 'https://github.com/ada/tween';
  expect(packageInLink(`https://easel.ignasr.com/packages/ada/tween/${add(repository)}`)).toBe(
    repository,
  );
  for (const link of [
    '',
    repository,
    'https://easel.ignasr.com/packages/ada/tween/',
    `https://easel.ignasr.com.evil.example/${add(repository)}`,
    `http://easel.ignasr.com/${add(repository)}`,
    `https://easel.ignasr.com/${add('https://evil.example/ada/tween')}`,
    `https://easel.ignasr.com/${add('https://github.com/ada/tween?x')}`,
    `https://easel.ignasr.com/${add('file:///C:/tween')}`,
  ]) {
    expect(packageInLink(link), link).toBeNull();
  }
});
