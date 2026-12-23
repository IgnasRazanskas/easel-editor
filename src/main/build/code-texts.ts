// Finds the texts in code and other files that can name an asset, for `used-files.ts`.
import ts from 'typescript';

/** Stands for a part of a text that is only known when the game runs. */
export const UNKNOWN = '\uffff';

/**
 * The texts in JavaScript, without its comments. One that is put together, such as
 * `'levels/' + n + '.json'`, is a single text with {@link UNKNOWN} in it.
 */
export function textsInCode(code: string): string[] {
  const texts: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) texts.push(node.text);
    else if (ts.isTemplateExpression(node) || isSum(node)) {
      const text = joined(node).replaceAll(/\uffff+/g, UNKNOWN);
      if (text !== UNKNOWN) texts.push(text);
    } else ts.forEachChild(node, visit);
  };
  /** The text that an expression makes. What is unknown can have texts of its own in it. */
  const joined = (node: ts.Node): string => {
    if (ts.isParenthesizedExpression(node)) return joined(node.expression);
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text;
    if (isSum(node)) return joined(node.left) + joined(node.right);
    if (ts.isTemplateExpression(node)) {
      const spans = node.templateSpans.map((span) => joined(span.expression) + span.literal.text);
      return node.head.text + spans.join('');
    }
    visit(node);
    return UNKNOWN;
  };
  visit(ts.createSourceFile('code.js', code, ts.ScriptTarget.Latest));
  return texts.flatMap((text) => {
    // Data that a bundler turned into a text, and HTML in templates.
    if (/^\s*[[{]/.test(text)) return textsInJson(text) ?? wordsIn(text);
    return /[<("']/.test(text) ? [text, ...wordsIn(text)] : [text];
  });
}

/** The texts in Rust code, without lines of comments. `{}` in them is {@link UNKNOWN}. */
export function textsInRust(code: string): string[] {
  const source = code.replaceAll(/^\s*\/\/.*$/gm, '');
  const texts = source.matchAll(/"((?:[^"\\]|\\.)*)"/gs);
  return [...texts].map(([, text = '']) => text.replaceAll(/\{[^{}]*\}/g, UNKNOWN));
}

/** All texts in JSON, also the keys. Null if it is damaged. */
export function textsInJson(json: string): string[] | null {
  try {
    return textsInData(JSON.parse(json));
  } catch {
    return null;
  }
}

/** All texts in values as JSON has them, also the keys. */
export function textsInData(data: unknown): string[] {
  const texts: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === 'string') texts.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) {
        texts.push(key);
        visit(item);
      }
    }
  };
  visit(data);
  return texts;
}

/** What can be a path in HTML, CSS or any other text: in quotes, in `url()`, a line or a word. */
export function wordsIn(text: string): string[] {
  const patterns = [
    /"([^"\r\n]+)"/g,
    /'([^'\r\n]+)'/g,
    /url\(\s*([^"')]+)\)/g,
    /^(.+)$/gm,
    /([^\s"'<>(){}[\],;=]+)/g,
  ];
  const words = patterns.flatMap((pattern) =>
    [...text.matchAll(pattern)].map(([, word = '']) => word.trim()),
  );
  return [...new Set(words)];
}

function isSum(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
}
