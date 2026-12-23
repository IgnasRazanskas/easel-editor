import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { minifyFiles } from './minify';

let folder: string;

beforeEach(() => (folder = mkdtempSync(join(tmpdir(), 'easel-minify-'))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

async function minify(name: string, text: string): Promise<string> {
  writeFileSync(join(folder, name), text);
  await minifyFiles(folder, [name]);
  return readFileSync(join(folder, name), 'utf8');
}

it('makes modules small, but keeps the names that scripts are found by', async () => {
  const code = await minify(
    'enemy.mjs',
    `/*! license */
import { Script } from 'playcanvas';
// a note
class Enemy extends Script {
  /** @attribute */
  speed = 1;
  update(deltaTime) {
    const distance = deltaTime * this.speed;
    this.entity.translate(distance, distance, 0);
  }
}
export { Enemy as Foe };
export const url = 'https://example.com/*not-a-comment*/';
`,
  );
  expect(code).not.toMatch(/license|a note|@attribute|deltaTime|distance|\n./);
  expect(code).toMatch(/class Enemy extends/);
  expect(code).toMatch(/ as Foe/);
  expect(code).toContain('https://example.com/*not-a-comment*/');
});

it('keeps what a classic script gives to others', async () => {
  const code = await minify(
    'library.js',
    '// note\nvar Library = {};\nfunction helper(argument) { return argument * 2; }\nlet other = 5;\nthis.x = 1;',
  );
  expect(code).not.toMatch(/note|argument/);
  for (const text of ['Library', 'function helper(', 'other', 'this.x']) {
    expect(code).toContain(text);
  }
});

it('leaves values in data alone', async () => {
  const json = '{\n  "a b": [1.0, 12345678901234567890],\n  "c": "x \\" : y",\n  "a b": -0\n}\n';
  expect(await minify('data.json', json)).toBe(
    '{"a b":[1.0,12345678901234567890],"c":"x \\" : y","a b":-0}',
  );
});

it('makes styles and shaders small', async () => {
  const css = await minify(
    'page.css',
    '/*! license */\n.a { background: url("x/*!y*/.png"); }\n/* note */\n.b .c { margin: 0px; }',
  );
  expect(css.trim()).toMatch(
    /^\.a\{background:url\(["']?x\/\*!y\*\/\.png["']?\)\}\.b \.c\{margin:0\}$/,
  );
  const shader =
    '// note\n#define A 1 // one\n\n  void main() {\n    /* two\n lines */ a = b / c;\n  }\n';
  expect(await minify('a.frag', shader)).toBe('#define A 1\nvoid main() {\na = b / c;\n}\n');
});

it('takes comments out of pages, but not text that matters', async () => {
  const page = `<!doctype html>
<html>
  <!-- note -->
  <head data-text="<!-- kept -->">
    <script type="importmap">
      { "imports": { "a": "./a.js" } }
    </script>
    <script>
      // note
      window.ready = true;
    </script>
    <style>
      /* note */
      body { margin: 0; }
    </style>
  </head>
  <body>
    <pre>
  two  <!-- kept -->
    lines</pre>
    <b>one</b>
    <i>two</i>
  </body>
</html>
`;
  expect(await minify('index.html', page)).toBe(`<!doctype html>
<html>
<head data-text="<!-- kept -->">
<script type="importmap">{"imports":{"a":"./a.js"}}</script>
<script>window.ready=!0;</script>
<style>body{margin:0}</style>
</head>
<body>
<pre>
  two  <!-- kept -->
    lines</pre>
<b>one</b>
<i>two</i>
</body>
</html>
`);
  const svg = '<svg><!-- note --><path d="M0 0"/></svg>';
  expect(await minify('a.svg', svg)).toBe('<svg><path d="M0 0"/></svg>');
});

it('leaves what it cannot read, and other files, as they are', async () => {
  for (const [name, text] of [
    ['broken.js', 'let = = 4 // note'],
    ['broken.json', '{ "a": 1, // note\n }'],
    ['notes.txt', '// a\n\n  b'],
  ] as const) {
    expect(await minify(name, text)).toBe(text);
  }
});
