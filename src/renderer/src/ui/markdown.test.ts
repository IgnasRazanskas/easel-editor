// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { renderMarkdown } from './markdown';

const openFile = vi.fn();
const html = (text: string): string =>
  renderMarkdown(text, openFile)
    .map((element) => element.outerHTML)
    .join('');

it('shows blocks', () => {
  expect(html('# Title #\nSome\ntext\n\n---\n> quoted\n> more')).toBe(
    '<h3>Title</h3><p>Some\ntext</p><hr><blockquote><p>quoted\nmore</p></blockquote>',
  );
  expect(html('```js\nconst a = "**b**";\n\n# no\n```\nafter')).toBe(
    '<pre data-language="js"><code>const a = "**b**";\n\n# no</code></pre><p>after</p>',
  );
  expect(html('| A | B |\n|---|:-:|\n| 1 | `x` |')).toBe(
    '<div class="markdown-table"><table><thead><tr><th>A</th><th>B</th></tr></thead>' +
      '<tbody><tr><td>1</td><td><code>x</code></td></tr></tbody></table></div>',
  );
});

it('shows lists in lists', () => {
  expect(html('- one\n  - inner\n- two\n\nafter')).toBe(
    '<ul><li>one<ul><li>inner</li></ul></li><li>two</li></ul><p>after</p>',
  );
  expect(html('3. a\n   - b\n\n   more\n4. c')).toBe(
    '<ol start="3"><li>a<ul><li>b</li></ul><p>more</p></li><li>c</li></ol>',
  );
  expect(html('- a\n1. b')).toBe('<ul><li>a</li></ul><ol start="1"><li>b</li></ol>');
});

it('shows formatted text', () => {
  expect(html('**bold _both_** and *it* `a*b*` ~~old~~ 2 * 3 * 4 snake_case_name \\*x\\*')).toBe(
    '<p><strong>bold <em>both</em></strong> and <em>it</em> <code>a*b*</code> <del>old</del> ' +
      '2 * 3 * 4 snake_case_name *x*</p>',
  );
});

it('shows text that is not complete yet', () => {
  expect(html('```js\nlet a')).toBe('<pre data-language="js"><code>let a</code></pre>');
  expect(html('some **bold')).toBe('<p>some **bold</p>');
  expect(html('-')).toBe('<ul><li></li></ul>');
  expect(html('')).toBe('');
});

it('never makes HTML or runs a link', () => {
  expect(html('<img src=x onerror="alert(1)">')).toBe(
    '<p>&lt;img src=x onerror="alert(1)"&gt;</p>',
  );
  expect(html('[x](javascript:alert(1))')).toBe('<p><span>x</span></p>');
  expect(html('[x](file:///etc/passwd)')).toBe('<p><span>x</span></p>');
});

it('opens links in the browser, and files in the code editor', () => {
  const [web] = renderMarkdown('See https://playcanvas.com/a_b.', openFile);
  const link = web!.querySelector('a')!;
  expect(link.outerHTML).toContain('href="https://playcanvas.com/a_b" target="_blank"');
  const [file] = renderMarkdown('[walk](src/scripts/my%20walk.mjs:12)', openFile);
  file!.querySelector('button')!.click();
  expect(openFile).toHaveBeenCalledWith('src/scripts/my walk.mjs');
});

it('stays quick with text that looks like markup', () => {
  const start = performance.now();
  for (const part of ['**a', '[a](', '`', '> ', '*a ', '- ']) html(part.repeat(3000));
  expect(performance.now() - start).toBeLessThan(5000);
});
