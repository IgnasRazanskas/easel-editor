// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { Changelog, Release } from '../../../shared/updates';
import { ChangelogPanel } from './changelog';

const release = (version: string): Release => ({
  version,
  date: '2026-12-24T12:00:00Z',
  notes: `## Fixes\n\n1. **ui:** fix ${version} ([1234567](https://github.com/a/b/commit/1234567))`,
});

let changelog: Changelog;
let check: () => Promise<Changelog>;

beforeEach(() => {
  localStorage.clear();
  changelog = {
    current: '0.1.0',
    releases: [release('0.3.0'), release('0.2.0'), release('0.1.0')],
    downloads: 'https://github.com/a/b/releases',
  };
  check = vi.fn(() => Promise.resolve(changelog));
});

const makePanel = (): ChangelogPanel =>
  new ChangelogPanel({ read: () => Promise.resolve({ ...changelog, releases: [] }), check });
const find = (panel: ChangelogPanel, selector: string): HTMLElement =>
  panel.element.querySelector<HTMLElement>(selector)!;
const details = (panel: ChangelogPanel) => [...panel.element.querySelectorAll('details')];

it('shows what is new and where to get it when there is an update', async () => {
  const panel = makePanel();
  await panel.refresh();
  expect(find(panel, '.changelog-bubble').hidden).toBe(false);
  expect(find(panel, '.changelog-bubble').textContent).toBe('2');
  expect(find(panel, '.changelog-update').textContent).toBe('Easel 0.3.0 is availableDownload');
  expect(find(panel, '.changelog-download').getAttribute('href')).toBe(changelog.downloads);
  expect(details(panel).map((d) => d.open)).toEqual([true, true, false]);
  expect(find(panel, '.changelog-notes li').textContent).toBe('ui: fix 0.3.0 (1234567)');
});

it('has no bubble when Easel is up to date', async () => {
  changelog.current = '0.3.0';
  const panel = makePanel();
  await panel.refresh();
  expect(find(panel, '.changelog-bubble').hidden).toBe(true);
  expect(find(panel, '.changelog-update').hidden).toBe(true);
  expect(find(panel, '.changelog-status').textContent).toBe('Easel 0.3.0 is up to date.');
  expect(details(panel).map((d) => d.open)).toEqual([true, false, false]);
});

it('remembers that the user collapsed it, and still shows the bubble', async () => {
  const toggle = find(makePanel(), '.changelog-toggle');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('false');

  const next = makePanel();
  await next.refresh();
  expect(next.element.classList.contains('collapsed')).toBe(true);
  expect(find(next, '.changelog-bubble').hidden).toBe(false);
  expect(find(next, '.changelog-toggle').title).toBe('Show changelog (2 new versions)');
  find(next, '.changelog-toggle').click();
  expect(makePanel().element.classList.contains('collapsed')).toBe(false);
});

it('checks again with the button, and not each time the window gets the focus', async () => {
  const panel = makePanel();
  await panel.refresh();
  await panel.refresh();
  expect(check).toHaveBeenCalledOnce();
  const [first] = details(panel);
  find(panel, '.changelog-check').click();
  await vi.waitFor(() => expect(find(panel, '.changelog-status').textContent).toMatch(/^You have/));
  expect(check).toHaveBeenCalledTimes(2);
  // The same releases stay as they are, with what the user opened.
  expect(details(panel)[0]).toBe(first);
});

it('says why it could not check, and keeps what it knew', async () => {
  const panel = makePanel();
  await panel.refresh();
  check = vi.fn();
  vi.mocked(check).mockRejectedValue(
    new Error("Error invoking remote method 'x': Error: Check your internet connection."),
  );
  const offline = new ChangelogPanel({ read: () => Promise.resolve(changelog), check });
  await offline.refresh();
  expect(find(offline, '.changelog-status').textContent).toBe(
    'Could not check for updates. Check your internet connection.',
  );
  expect(details(offline)).toHaveLength(3);
});
