import { posix } from 'node:path';
import ts from 'typescript';
import {
  ATTRIBUTE_SOURCES,
  canBeEmpty,
  isAttributeSource,
  resolveAttributeValue,
  zeroValue,
  type AttributeOption,
  type AttributeSource,
  type BinaryOperator,
  type Condition,
  type JsonValue,
  type ScriptAttribute,
  type ScriptAttributeType,
  type ScriptInfo,
} from '../../shared/scripts';

/**
 * Finds PlayCanvas scripts and their attributes in source files, without running them.
 *
 * Both kinds of script the PlayCanvas web editor knows are supported:
 * - classes that extend `Script`, with attributes marked by JSDoc tags (`@attribute`, `@range`,
 *   `@title`, `@enum`, `@interface`…), in JavaScript or TypeScript;
 * - classic `pc.createScript('name')` scripts with `attributes.add('speed', { type: 'number' })`.
 *
 * {@link indexScriptFile} does the slow part, parsing one file, so its result can be kept until
 * the file changes. {@link collectScripts} then links the files: enums, groups and base classes
 * may be imported from other files.
 */

type ClassNode = ts.ClassDeclaration | ts.ClassExpression;
type Declaration =
  | ClassNode
  | ts.EnumDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.VariableDeclaration;
type ValueMember = ts.PropertyDeclaration | ts.PropertySignature | ts.AccessorDeclaration;

type ExportTarget = { local: string } | { from: string; name: string } | { node: Declaration };

export interface ScriptFile {
  path: string;
  classes: ClassNode[];
  declarations: Map<string, Declaration>;
  imports: Map<string, { from: string; name: string }>;
  exports: Map<string, ExportTarget>;
  starExports: string[];
  /** `var X = pc.createScript('x')` */
  classicScripts: { name: string; variable: string | undefined }[];
  /** `pc.registerScript(X, 'x')` and `X.scriptName = 'x'`, by class name. */
  registeredNames: Map<string, string>;
  /** `X.attributes.add('speed', { … })` */
  attributeCalls: { target: string; name: string; options: ts.Expression | undefined }[];
  syntaxError: string | undefined;
}

export interface ScriptCollection {
  scripts: ScriptInfo[];
  /** What the code of each script is, also of those that share a name. */
  sources: ScriptSource[];
  /** Messages for the user, such as syntax errors. */
  problems: string[];
}

/** Where the code of a script is that a game can register. */
export interface ScriptSource {
  name: string;
  path: string;
  /** Its class, for scripts that are not classic ones. */
  class?: ScriptClass;
}

export interface ScriptClass {
  /** The name that its file exports it by. */
  exportedAs: string;
  /** Whether that name is also a type, as it is not for a class in a variable or with type parameters. */
  isType: boolean;
  /** The class and those it extends, base first and without those of the engine. */
  chain: { path: string; name: string | undefined }[];
}

// --- Indexing one file ---------------------------------------------------------------------

export function indexScriptFile(path: string, text: string): ScriptFile {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const file: ScriptFile = {
    path,
    classes: [],
    declarations: new Map(),
    imports: new Map(),
    exports: new Map(),
    starExports: [],
    classicScripts: [],
    registeredNames: new Map(),
    attributeCalls: [],
    syntaxError: findSyntaxError(source),
  };
  const declare = (node: ts.Node): void => {
    const name = declaredName(node);
    if (!name || file.declarations.has(name)) return;
    file.declarations.set(name, node as Declaration);
  };
  const visit = (node: ts.Node): void => {
    declare(node);
    if (ts.isClassLike(node)) file.classes.push(node);
    else if (ts.isCallExpression(node)) indexCall(file, node);
    else if (isAssignment(node)) indexAssignment(file, node);
    ts.forEachChild(node, visit);
  };
  // Top-level names first, so a variable inside a function never hides them.
  for (const statement of source.statements) {
    indexModuleStatement(file, statement);
    if (ts.isVariableStatement(statement)) statement.declarationList.declarations.forEach(declare);
    else declare(statement);
  }
  visit(source);
  return file;
}

function declaredName(node: ts.Node): string | undefined {
  if (ts.isClassLike(node) || ts.isEnumDeclaration(node)) return node.name?.text;
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return node.name.text;
  if (!ts.isVariableDeclaration(node) || !node.initializer) return undefined;
  return ts.isIdentifier(node.name) ? node.name.text : undefined;
}

/** A class's own name, or the variable it is assigned to. */
function className(node: ClassNode): string | undefined {
  return node.name ? node.name.text : assignedName(node);
}

/** `X` in `var X = <node>` and `X = <node>`. */
function assignedName(node: ts.Node): string | undefined {
  const { parent } = node;
  let target: ts.Node | undefined;
  if (ts.isVariableDeclaration(parent)) target = parent.name;
  else if (isAssignment(parent)) target = parent.left;
  return target && ts.isIdentifier(target) ? target.text : undefined;
}

function indexModuleStatement(file: ScriptFile, statement: ts.Statement): void {
  // Types imported for JSDoc only: `@import { Mode } from './mode.mjs'`.
  for (const tag of ts.getJSDocTags(statement)) {
    if (ts.isJSDocImportTag(tag)) indexImport(file, tag.importClause, tag.moduleSpecifier);
  }
  if (ts.isImportDeclaration(statement)) {
    indexImport(file, statement.importClause, statement.moduleSpecifier);
  } else if (ts.isExportDeclaration(statement)) {
    indexExport(file, statement);
  } else if (ts.isExportAssignment(statement)) {
    const value = unwrap(statement.expression);
    if (ts.isIdentifier(value)) file.exports.set('default', { local: value.text });
    else if (ts.isClassExpression(value)) file.exports.set('default', { node: value });
  } else if (ts.isClassDeclaration(statement)) {
    const isDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
    if (isDefault) file.exports.set('default', { node: statement });
  }
}

function indexImport(
  file: ScriptFile,
  clause: ts.ImportClause | undefined,
  specifier: ts.Expression,
): void {
  if (!clause || !ts.isStringLiteral(specifier)) return;
  const from = specifier.text;
  if (clause.name) file.imports.set(clause.name.text, { from, name: 'default' });
  if (!clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return;
  for (const element of clause.namedBindings.elements) {
    const name = (element.propertyName ?? element.name).text;
    file.imports.set(element.name.text, { from, name });
  }
}

function indexExport(file: ScriptFile, statement: ts.ExportDeclaration): void {
  const specifier = statement.moduleSpecifier;
  const from = specifier && ts.isStringLiteral(specifier) ? specifier.text : undefined;
  if (!statement.exportClause) {
    if (from) file.starExports.push(from);
    return;
  }
  if (!ts.isNamedExports(statement.exportClause)) return;
  for (const element of statement.exportClause.elements) {
    const name = (element.propertyName ?? element.name).text;
    file.exports.set(element.name.text, from ? { from, name } : { local: name });
  }
}

/** Notes `X.scriptName = 'x'`. */
function indexAssignment(file: ScriptFile, node: ts.BinaryExpression): void {
  if (!ts.isPropertyAccessExpression(node.left)) return;
  const { expression: target, name } = node.left;
  if (name.text !== 'scriptName' || !ts.isIdentifier(target)) return;
  const value = unwrap(node.right);
  if (ts.isStringLiteralLike(value)) file.registeredNames.set(target.text, value.text);
}

/** Notes `createScript`, `registerScript` and `X.attributes.add` calls. */
function indexCall(file: ScriptFile, call: ts.CallExpression): void {
  const [first, second] = call.arguments;
  const callee = lastName(call.expression);
  if (!first) return;
  if (callee === 'registerScript') {
    if (!second || !ts.isIdentifier(first) || !ts.isStringLiteralLike(second)) return;
    file.registeredNames.set(first.text, second.text);
    return;
  }
  if (!ts.isStringLiteralLike(first)) return;
  if (callee === 'createScript') {
    file.classicScripts.push({ name: first.text, variable: assignedName(call) });
  } else if (callee === 'add' && ts.isPropertyAccessExpression(call.expression)) {
    const attributes = call.expression.expression;
    if (!ts.isPropertyAccessExpression(attributes)) return;
    if (attributes.name.text !== 'attributes' || !ts.isIdentifier(attributes.expression)) return;
    const target = attributes.expression.text;
    file.attributeCalls.push({ target, name: first.text, options: second });
  }
}

function findSyntaxError(source: ts.SourceFile): string | undefined {
  // Not in the public types, but the only way to get syntax errors without building a program.
  const { parseDiagnostics } = source as { parseDiagnostics?: ts.DiagnosticWithLocation[] };
  const first = parseDiagnostics?.[0];
  if (!first) return undefined;
  const { line } = source.getLineAndCharacterOfPosition(first.start);
  const message = ts.flattenDiagnosticMessageText(first.messageText, ' ');
  return `${source.fileName}:${line + 1}: ${message}`;
}

// --- Linking files -------------------------------------------------------------------------

export function collectScripts(
  files: readonly ScriptFile[],
  readModule?: ReadModule,
): ScriptCollection {
  return new Linker(files, readModule).collect();
}

/**
 * Reads a file that is not one of those with scripts, but can have what they build on: the base class
 * that a package has in a file of its own. Undefined if there is none at that path.
 */
export type ReadModule = (path: string) => ScriptFile | undefined;

interface TypeInfo {
  type: ScriptAttributeType;
  curveSet?: boolean;
  array?: boolean;
  options?: AttributeOption[];
  schema?: ScriptAttribute[];
}

interface Located<T> {
  file: ScriptFile;
  node: T;
}

const ENGINE_TYPES: ReadonlyMap<string, ScriptAttributeType> = new Map([
  ['Boolean', 'boolean'],
  ['Number', 'number'],
  ['String', 'string'],
  ['Vec2', 'vec2'],
  ['Vec3', 'vec3'],
  ['Vec4', 'vec4'],
  ['Color', 'rgba'],
  ['Entity', 'entity'],
  ['GraphNode', 'entity'],
  ['Asset', 'asset'],
  ['Curve', 'curve'],
]);

const CLASSIC_TYPES: ReadonlySet<string> = new Set<ScriptAttributeType>([
  'boolean',
  'number',
  'string',
  'vec2',
  'vec3',
  'vec4',
  'rgb',
  'rgba',
  'entity',
  'asset',
  'curve',
  'json',
]);

const VECTOR_CONSTANTS: ReadonlyMap<string, number[]> = new Map([
  ['Vec2.ZERO', [0, 0]],
  ['Vec2.ONE', [1, 1]],
  ['Vec2.UP', [0, 1]],
  ['Vec2.DOWN', [0, -1]],
  ['Vec2.LEFT', [-1, 0]],
  ['Vec2.RIGHT', [1, 0]],
  ['Vec3.ZERO', [0, 0, 0]],
  ['Vec3.ONE', [1, 1, 1]],
  ['Vec3.UP', [0, 1, 0]],
  ['Vec3.DOWN', [0, -1, 0]],
  ['Vec3.LEFT', [-1, 0, 0]],
  ['Vec3.RIGHT', [1, 0, 0]],
  ['Vec3.FORWARD', [0, 0, -1]],
  ['Vec3.BACK', [0, 0, 1]],
  ['Vec4.ZERO', [0, 0, 0, 0]],
  ['Vec4.ONE', [1, 1, 1, 1]],
  ['Color.BLACK', [0, 0, 0, 1]],
  ['Color.WHITE', [1, 1, 1, 1]],
  ['Color.GRAY', [0.5, 0.5, 0.5, 1]],
  ['Color.RED', [1, 0, 0, 1]],
  ['Color.GREEN', [0, 1, 0, 1]],
  ['Color.BLUE', [0, 0, 1, 1]],
  ['Color.YELLOW', [1, 1, 0, 1]],
  ['Color.MAGENTA', [1, 0, 1, 1]],
  ['Color.CYAN', [0, 1, 1, 1]],
]);

const CONDITION_OPERATORS: ReadonlyMap<ts.SyntaxKind, BinaryOperator> = new Map([
  [ts.SyntaxKind.AmpersandAmpersandToken, '&&'],
  [ts.SyntaxKind.BarBarToken, '||'],
  [ts.SyntaxKind.EqualsEqualsToken, '==='],
  [ts.SyntaxKind.EqualsEqualsEqualsToken, '==='],
  [ts.SyntaxKind.ExclamationEqualsToken, '!=='],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, '!=='],
  [ts.SyntaxKind.LessThanToken, '<'],
  [ts.SyntaxKind.LessThanEqualsToken, '<='],
  [ts.SyntaxKind.GreaterThanToken, '>'],
  [ts.SyntaxKind.GreaterThanEqualsToken, '>='],
]);

const MODULE_EXTENSIONS = ['', '.ts', '.js', '.mjs', '.mts', '.tsx', '.jsx', '.cjs', '.cts'];

/** Reads a condition like those of `@visibleif`, without the braces. Undefined if it is not one. */
export function readCondition(text: string): Condition | undefined {
  return new Linker([]).parseCondition(indexScriptFile('condition.js', ''), `{${text}}`);
}

/** Stops runaway lookups in code that refers to itself. */
const MAX_DEPTH = 20;

class Linker {
  private readonly byPath: ReadonlyMap<string, ScriptFile>;
  private readonly scripts = new Map<string, ScriptInfo>();
  private readonly sources: ScriptSource[] = [];
  private readonly problems: string[] = [];

  constructor(
    private readonly files: readonly ScriptFile[],
    private readonly readModule: ReadModule = () => undefined,
  ) {
    this.byPath = new Map(files.map((f) => [f.path, f]));
  }

  collect(): ScriptCollection {
    for (const file of this.files) {
      const before = this.scripts.size;
      for (const { name, variable } of file.classicScripts) {
        this.add({ name, path: file.path, attributes: this.classicAttributes(file, variable) });
        this.sources.push({ name, path: file.path });
      }
      for (const node of file.classes) {
        const chain = this.scriptClassChain({ file, node });
        if (!chain || hasModifier(node, ts.SyntaxKind.AbstractKeyword)) continue;
        const name = this.scriptName({ file, node });
        if (!name) continue;
        this.add({ name, path: file.path, attributes: this.classAttributes(chain) });
        const exportedAs = exportedName(file, node);
        // The game does not register the others.
        if (exportedAs) this.sources.push(describeClass(name, exportedAs, chain));
      }
      // Other files of the project may have errors too, but only scripts matter here.
      if (file.syntaxError && this.scripts.size > before) this.problems.push(file.syntaxError);
    }
    const scripts = [...this.scripts.values()].sort((a, b) => a.name.localeCompare(b.name));
    return { scripts, sources: this.sources, problems: this.problems };
  }

  private add(script: ScriptInfo): void {
    const { name, path } = script;
    const existing = this.scripts.get(name);
    if (!existing) this.scripts.set(name, script);
    else if (existing.path !== path) {
      this.problems.push(`Two scripts are named "${name}": ${existing.path} and ${path}`);
    }
  }

  private reportUnsupported(file: ScriptFile, attribute: string): void {
    this.problems.push(`${file.path}: the type of attribute "${attribute}" is not supported`);
  }

  // --- Names across files ---

  private find(
    file: ScriptFile,
    name: string,
    seen = new Set<string>(),
  ): Located<Declaration> | undefined {
    const node = file.declarations.get(name);
    if (node) return { file, node };
    const imported = file.imports.get(name);
    return imported && this.findExport(file, imported.from, imported.name, seen);
  }

  private findExport(
    importer: ScriptFile,
    specifier: string,
    name: string,
    seen = new Set<string>(),
  ): Located<Declaration> | undefined {
    const file = this.resolveModule(importer.path, specifier);
    const key = `${file?.path}#${name}`;
    if (!file || seen.has(key)) return undefined;
    seen.add(key);
    const target = file.exports.get(name);
    if (target) {
      if ('node' in target) return { file, node: target.node };
      if ('from' in target) return this.findExport(file, target.from, target.name, seen);
      return this.find(file, target.local, seen);
    }
    const node = file.declarations.get(name);
    if (node) return { file, node };
    for (const star of file.starExports) {
      const found = this.findExport(file, star, name, seen);
      if (found) return found;
    }
    return undefined;
  }

  /** Resolves relative imports, and Vite's usual `@/` alias for `src/`. */
  private resolveModule(importer: string, specifier: string): ScriptFile | undefined {
    let base: string;
    if (specifier.startsWith('.')) base = posix.join(posix.dirname(importer), specifier);
    else if (specifier.startsWith('@/')) base = `src/${specifier.slice(2)}`;
    else if (specifier.startsWith('/')) base = specifier.slice(1);
    else if (/^[a-z][a-z0-9_-]*$/.test(specifier)) base = `public/__packages/${specifier}/index`;
    else return undefined;
    // TypeScript files are often imported with a .js extension.
    const withoutExtension = base.replace(/\.m?js$/, '');
    for (const candidate of [base, withoutExtension, `${base}/index`]) {
      for (const extension of MODULE_EXTENSIONS) {
        const path = candidate + extension;
        const file = this.byPath.get(path) ?? this.readModule(path);
        if (file) return file;
      }
    }
    return undefined;
  }

  /** The name something has in the engine, undoing `import { Vec3 as V }`. */
  private engineName(file: ScriptFile, name: string): string {
    return file.imports.get(name)?.name ?? name;
  }

  private engineType(file: ScriptFile, name: string): TypeInfo | undefined {
    const engine = this.engineName(file, name);
    if (engine === 'CurveSet') return { type: 'curve', curveSet: true };
    const type = ENGINE_TYPES.get(engine);
    return type && { type };
  }

  // --- Script classes ---

  /** The class and its base classes, base first, if it is a script. */
  private scriptClassChain(located: Located<ClassNode>): Located<ClassNode>[] | undefined {
    const chain: Located<ClassNode>[] = [];
    let { file, node } = located;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      chain.unshift({ file, node });
      const base = baseClass(node);
      const name = base && lastName(base);
      if (!name) return undefined;
      const found = ts.isIdentifier(base) ? this.find(file, name) : undefined;
      const parent = found && asClass(found.node);
      if (!found || !parent) {
        const engineName = this.engineName(file, name);
        return engineName === 'Script' || engineName === 'ScriptType' ? chain : undefined;
      }
      file = found.file;
      node = parent;
    }
    return undefined;
  }

  /** Mirrors how PlayCanvas names a script class. */
  private scriptName({ file, node }: Located<ClassNode>): string | undefined {
    const name = className(node);
    const registered = name && file.registeredNames.get(name);
    if (registered) return registered;
    for (const member of node.members) {
      if (!isStatic(member) || !member.name) continue;
      if (memberName(member.name) !== 'scriptName') continue;
      let value: ts.Expression | undefined;
      if (ts.isPropertyDeclaration(member)) value = member.initializer;
      else if (ts.isGetAccessor(member)) {
        value = member.body?.statements.find(ts.isReturnStatement)?.expression;
      }
      const text = value && this.evaluate(file, value);
      if (typeof text === 'string' && text) return text;
    }
    return name && name.charAt(0).toLowerCase() + name.slice(1);
  }

  private classAttributes(chain: readonly Located<ClassNode>[]): ScriptAttribute[] {
    const attributes = new Map<string, ScriptAttribute>();
    for (const { file, node } of chain) {
      for (const member of node.members) {
        if (isStatic(member) || !isValueMember(member)) continue;
        const tags = readTags(member);
        if (!tags.text.has('attribute')) continue;
        const attribute = this.memberAttribute(file, member, tags, 0);
        if (attribute) attributes.set(attribute.name, attribute);
        else this.reportUnsupported(file, memberName(member.name) ?? '?');
      }
      for (const attribute of this.classicAttributes(file, className(node))) {
        attributes.set(attribute.name, attribute);
      }
    }
    return [...attributes.values()];
  }

  /** Fields of a group: every public property of an `@interface` class or a TS interface. */
  private groupSchema(
    file: ScriptFile,
    members: readonly (ts.ClassElement | ts.TypeElement)[],
    depth: number,
  ): ScriptAttribute[] {
    const schema: ScriptAttribute[] = [];
    for (const member of members) {
      if (!ts.isPropertyDeclaration(member) && !ts.isPropertySignature(member)) continue;
      if (isStatic(member) || hasModifier(member, ts.SyntaxKind.PrivateKeyword)) continue;
      const tags = readTags(member);
      if (tags.text.has('private') || tags.text.has('ignore')) continue;
      const attribute = this.memberAttribute(file, member, tags, depth + 1);
      if (attribute) schema.push(attribute);
    }
    return schema;
  }

  private memberAttribute(
    file: ScriptFile,
    member: ValueMember,
    tags: Tags,
    depth: number,
  ): ScriptAttribute | undefined {
    const name = memberName(member.name);
    if (!name || depth > MAX_DEPTH) return undefined;
    const initializer = ts.isPropertyDeclaration(member) ? member.initializer : undefined;
    const typeNode = tags.type ?? declaredType(member);
    let info = typeNode && this.typeFromNode(file, typeNode, depth);
    if (!info && initializer) info = this.typeFromValue(file, initializer, depth);
    if (!info) return undefined;

    const text = (tag: string): string | undefined => tags.text.get(tag);
    const [min, max] = parseRange(text('range'));
    const visibleIf = this.parseCondition(file, text('visibleif'));
    const enabledIf = this.parseCondition(file, text('enabledif'));
    const source = text('from');
    const from =
      source === undefined ? undefined : this.readSource(file, name, info, source, depth);
    const value = initializer && this.evaluate(file, initializer);
    return finishAttribute(
      {
        name,
        ...info,
        ...textProperty('title', text('title')),
        ...textProperty('description', text('description') || tags.comment),
        ...textProperty('header', text('header')),
        ...(tags.text.has('space') ? { space: true } : {}),
        ...textProperty('placeholder', text('placeholder')),
        ...textProperty('assetType', text('resource')),
        ...numberProperty('min', min),
        ...numberProperty('max', max),
        ...numberProperty('step', stepFrom(text('step'), text('precision'))),
        ...(visibleIf ? { visibleIf } : {}),
        ...(enabledIf ? { enabledIf } : {}),
        ...(from ? { from } : {}),
        ...(tags.text.has('required') ? { required: true } : {}),
      },
      value === undefined ? parseDefaultTag(text('default')) : value,
    );
  }

  /** What `@from` names, which has to fit the type. Anything else is reported. */
  private readSource(
    file: ScriptFile,
    name: string,
    { type, array }: TypeInfo,
    text: string,
    depth: number,
  ): AttributeSource | undefined {
    const report = (problem: string): undefined => {
      this.problems.push(`${file.path}: @from of attribute "${name}" ${problem}`);
    };
    const [source = ''] = text.split(/\s/);
    if (!isAttributeSource(source)) {
      return report(`has to be one of ${Object.keys(ATTRIBUTE_SOURCES).join(', ')}`);
    }
    if (depth > 0) return report('does not work on the fields of a group');
    const wanted = ATTRIBUTE_SOURCES[source];
    if (type !== wanted || array) return report(`needs the type ${wanted} for ${source}`);
    return source;
  }

  // --- Classic scripts ---

  private classicAttributes(file: ScriptFile, target: string | undefined): ScriptAttribute[] {
    const attributes: ScriptAttribute[] = [];
    for (const call of file.attributeCalls) {
      if (call.target !== target) continue;
      const options = call.options && this.evaluate(file, call.options);
      const attribute = classicAttribute(call.name, options);
      if (attribute) attributes.push(attribute);
      else this.reportUnsupported(file, call.name);
    }
    return attributes;
  }

  // --- Types ---

  private typeFromNode(file: ScriptFile, node: ts.TypeNode, depth: number): TypeInfo | undefined {
    if (depth > MAX_DEPTH) return undefined;
    switch (node.kind) {
      case ts.SyntaxKind.BooleanKeyword:
        return { type: 'boolean' };
      case ts.SyntaxKind.NumberKeyword:
        return { type: 'number' };
      case ts.SyntaxKind.StringKeyword:
        return { type: 'string' };
    }
    const inner = innerType(node);
    if (inner) return this.typeFromNode(file, inner, depth + 1);
    if (ts.isArrayTypeNode(node)) {
      return asArray(this.typeFromNode(file, node.elementType, depth + 1));
    }
    if (ts.isUnionTypeNode(node)) {
      const members = node.types.filter((t) => !isNullish(t));
      const [first] = members;
      if (first && members.length === 1) return this.typeFromNode(file, first, depth + 1);
      return optionsType(members.map((m) => [undefined, literalTypeValue(m)]));
    }
    if (ts.isLiteralTypeNode(node)) return optionsType([[undefined, literalTypeValue(node)]]);
    if (ts.isTypeLiteralNode(node)) {
      return { type: 'json', schema: this.groupSchema(file, node.members, depth) };
    }
    if (ts.isTypeReferenceNode(node)) {
      const name = entityName(node.typeName);
      const [argument] = node.typeArguments ?? [];
      if (argument && (name === 'Array' || name === 'ReadonlyArray')) {
        return asArray(this.typeFromNode(file, argument, depth + 1));
      }
      const found = ts.isIdentifier(node.typeName) ? this.find(file, name) : undefined;
      const declared = found && this.typeFromDeclaration(found, depth + 1);
      return declared ?? this.engineType(file, name);
    }
    if (ts.isImportTypeNode(node) && node.qualifier) {
      const name = entityName(node.qualifier);
      const module = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
      if (!module || !ts.isStringLiteral(module)) return undefined;
      const found = this.findExport(file, module.text, name);
      return found ? this.typeFromDeclaration(found, depth + 1) : this.engineType(file, name);
    }
    return undefined;
  }

  private typeFromDeclaration(found: Located<Declaration>, depth: number): TypeInfo | undefined {
    const { file, node } = found;
    if (ts.isEnumDeclaration(node) || ts.isVariableDeclaration(node)) {
      const value = this.evaluateDeclaration(found, depth + 1);
      return isRecord(value) ? optionsType(Object.entries(value)) : undefined;
    }
    if (ts.isTypeAliasDeclaration(node)) return this.typeFromNode(file, node.type, depth);
    if (ts.isClassLike(node) && this.scriptClassChain({ file, node })) return undefined;
    return { type: 'json', schema: this.groupSchema(file, node.members, depth) };
  }

  /** Type of an attribute that only has an initial value, e.g. `speed = 5`. */
  private typeFromValue(
    file: ScriptFile,
    expression: ts.Expression,
    depth: number,
  ): TypeInfo | undefined {
    if (depth > MAX_DEPTH) return undefined;
    const value = unwrap(expression);
    if (isCloneCall(value)) {
      return this.typeFromValue(file, value.expression.expression, depth + 1);
    }
    if (ts.isNewExpression(value)) {
      const name = lastName(value.expression);
      const found = name ? this.find(file, name) : undefined;
      if (found) return this.typeFromDeclaration(found, depth + 1);
      return name ? this.engineType(file, name) : undefined;
    }
    if (ts.isArrayLiteralExpression(value)) {
      const [first] = value.elements;
      return first && asArray(this.typeFromValue(file, first, depth + 1));
    }
    if (ts.isPropertyAccessExpression(value)) {
      const owner = lastName(value.expression);
      if (owner && this.vectorConstant(file, value)) return this.engineType(file, owner);
      const found = owner ? this.find(file, owner) : undefined;
      if (found && isEnum(found.node)) return this.typeFromDeclaration(found, depth + 1);
    }
    const result = this.evaluate(file, value);
    if (typeof result === 'boolean') return { type: 'boolean' };
    if (typeof result === 'number') return { type: 'number' };
    return typeof result === 'string' ? { type: 'string' } : undefined;
  }

  // --- Values ---

  /**
   * Value of an expression that can be known without running code. Anything else is undefined,
   * also inside arrays and objects.
   */
  private evaluate(file: ScriptFile, expression: ts.Expression, depth = 0): unknown {
    if (depth > MAX_DEPTH) return undefined;
    const node = unwrap(expression);
    const next = (e: ts.Expression): unknown => this.evaluate(file, e, depth + 1);

    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(next);
    if (ts.isObjectLiteralExpression(node)) {
      const object: Record<string, unknown> = {};
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const name = memberName(property.name);
        const value = next(property.initializer);
        if (name && value !== undefined) object[name] = value;
      }
      return object;
    }
    if (ts.isPrefixUnaryExpression(node)) {
      const value = next(node.operand);
      if (node.operator !== ts.SyntaxKind.MinusToken) return undefined;
      return typeof value === 'number' ? -value : undefined;
    }
    if (ts.isBinaryExpression(node)) {
      return calculate(node.operatorToken.kind, next(node.left), next(node.right));
    }
    if (ts.isNewExpression(node)) {
      const name = lastName(node.expression);
      const info = name ? this.engineType(file, name) : undefined;
      const args = (node.arguments ?? []).map(next);
      if (info?.type === 'curve') {
        let keys = args[0];
        if (info.curveSet) {
          if (args.length > 1) keys = args;
          else if (!args.length) keys = [[]];
          else if (typeof keys === 'number' && Number.isInteger(keys) && keys > 0 && keys <= 64)
            keys = Array.from({ length: keys }, () => []);
        } else if (!args.length) keys = [];
        return { type: 1, keys };
      }
      return info && vectorFrom(info.type, args);
    }
    if (isCloneCall(node)) return next(node.expression.expression);
    if (ts.isIdentifier(node)) {
      const found = this.find(file, node.text);
      return found && this.evaluateDeclaration(found, depth + 1);
    }
    if (ts.isPropertyAccessExpression(node)) {
      if (node.getText() === 'Math.PI') return Math.PI;
      const constant = this.vectorConstant(file, node);
      if (constant) return constant;
      const object = next(node.expression);
      const key = node.name.text;
      return isRecord(object) && Object.hasOwn(object, key) ? object[key] : undefined;
    }
    return undefined;
  }

  private evaluateDeclaration({ file, node }: Located<Declaration>, depth: number): unknown {
    if (ts.isVariableDeclaration(node)) {
      return node.initializer && this.evaluate(file, node.initializer, depth + 1);
    }
    if (!ts.isEnumDeclaration(node)) return undefined;
    const values: Record<string, unknown> = {};
    let implicit: number | undefined = 0;
    for (const member of node.members) {
      let value: unknown = implicit;
      if (member.initializer) value = this.evaluate(file, member.initializer, depth + 1);
      implicit = typeof value === 'number' ? value + 1 : undefined;
      const name = memberName(member.name);
      if (name && value !== undefined) values[name] = value;
    }
    return values;
  }

  /** `Vec3.UP`, `pc.Color.RED`… */
  private vectorConstant(
    file: ScriptFile,
    node: ts.PropertyAccessExpression,
  ): number[] | undefined {
    const owner = lastName(node.expression) ?? '';
    return VECTOR_CONSTANTS.get(`${this.engineName(file, owner)}.${node.name.text}`);
  }

  parseCondition(file: ScriptFile, text: string | undefined): Condition | undefined {
    const expression = text && /^\{([\s\S]*)\}$/.exec(text)?.[1];
    if (!expression) return undefined;
    const source = ts.createSourceFile('if.js', `(${expression})`, ts.ScriptTarget.Latest, true);
    const [statement] = source.statements;
    if (!statement || !ts.isExpressionStatement(statement)) return undefined;
    return this.toCondition(file, statement.expression);
  }

  private toCondition(file: ScriptFile, expression: ts.Expression): Condition | undefined {
    const node = unwrap(expression);
    if (ts.isIdentifier(node)) {
      // Without a text, something is missing, as in `count >`.
      return node.text === '' ? undefined : { op: 'attribute', name: node.text };
    }
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const of = this.toCondition(file, node.operand);
      return of && { op: '!', of };
    }
    if (ts.isBinaryExpression(node)) {
      const op = CONDITION_OPERATORS.get(node.operatorToken.kind);
      const left = this.toCondition(file, node.left);
      const right = this.toCondition(file, node.right);
      return op && left && right && { op, left, right };
    }
    const value = this.evaluate(file, node);
    return value === undefined ? undefined : { op: 'value', value: value as JsonValue };
  }
}

// --- Attributes ----------------------------------------------------------------------------

type PartialAttribute = Omit<ScriptAttribute, 'array' | 'default'> & { array?: boolean };

function finishAttribute(partial: PartialAttribute, value: unknown): ScriptAttribute {
  const array = partial.array ?? false;
  const attribute: ScriptAttribute = {
    ...partial,
    array,
    default: array ? [] : zeroValue(partial),
  };
  // Numbers and the like always have a value.
  if (!canBeEmpty(attribute)) delete attribute.required;
  return { ...attribute, default: resolveAttributeValue(attribute, value) };
}

/** Attribute from the options object of `attributes.add`, or an entry of its `schema`. */
function classicAttribute(name: string, options: unknown): ScriptAttribute | undefined {
  if (!isRecord(options)) return undefined;
  const { type, enum: choices, schema } = options;
  if (typeof type !== 'string' || !CLASSIC_TYPES.has(type)) return undefined;
  const attribute: PartialAttribute = {
    name,
    type: type as ScriptAttributeType,
    array: options['array'] === true,
    ...textProperty('title', options['title']),
    ...textProperty('description', options['description']),
    ...textProperty('header', options['header']),
    ...(options['space'] === true ? { space: true } : {}),
    ...textProperty('placeholder', options['placeholder']),
    ...textProperty('assetType', options['assetType']),
    ...numberProperty('min', options['min']),
    ...numberProperty('max', options['max']),
    ...numberProperty('step', stepFrom(options['step'], options['precision'])),
    ...(options['required'] === true ? { required: true } : {}),
  };
  if (Array.isArray(choices)) {
    // [{ 'Label': value }, …]
    const entries = choices.filter(isRecord).flatMap((choice) => Object.entries(choice));
    const enumType = optionsType(entries);
    if (enumType?.options) attribute.options = enumType.options;
  }
  if (type === 'json') {
    attribute.schema = [];
    for (const field of Array.isArray(schema) ? schema.filter(isRecord) : []) {
      if (typeof field['name'] !== 'string') continue;
      const child = classicAttribute(field['name'], field);
      if (child) attribute.schema.push(child);
    }
  }
  return finishAttribute(attribute, options['default']);
}

function asArray(type: TypeInfo | undefined): TypeInfo | undefined {
  return type && !type.array ? { ...type, array: true } : undefined;
}

/** An attribute with fixed choices. Undefined unless all are plain values of the same type. */
function optionsType(
  choices: readonly (readonly [label: string | undefined, value: unknown])[],
): TypeInfo | undefined {
  const options: AttributeOption[] = [];
  let type: TypeInfo['type'] | undefined;
  for (const [label, value] of choices) {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return undefined;
    }
    const valueType = typeof value as 'string' | 'number' | 'boolean';
    if (type && type !== valueType) return undefined;
    type = valueType;
    options.push({ label: label ?? String(value), value });
  }
  return type && { type, options };
}

/** Value of `new Vec3(…)` and the like. */
function vectorFrom(type: ScriptAttributeType, args: unknown[]): number[] | undefined {
  const list: unknown[] = Array.isArray(args[0]) ? args[0] : args;
  const [x = 0, y = 0, z = 0, w] = list.map((n) => Number(n) || 0);
  switch (type) {
    case 'vec2':
      return [x, y];
    case 'vec3':
      return [x, y, z];
    case 'vec4':
      return [x, y, z, w ?? 0];
    case 'rgba':
      return [x, y, z, w ?? 1];
    default:
      return undefined;
  }
}

/** `{ title: 'Speed' }`, or nothing if there is no text. */
function textProperty<K extends string>(key: K, value: unknown): { [P in K]?: string } {
  if (typeof value !== 'string' || value.trim() === '') return {};
  return { [key]: value.replace(/\s+/g, ' ').trim() } as { [P in K]?: string };
}

function numberProperty<K extends string>(key: K, value: unknown): { [P in K]?: number } {
  if (typeof value !== 'number' || !Number.isFinite(value)) return {};
  return { [key]: value } as { [P in K]?: number };
}

// --- JSDoc tags ----------------------------------------------------------------------------

interface Tags {
  /** Text after each tag, by lower-case tag name. */
  text: Map<string, string>;
  type: ts.TypeNode | undefined;
  /** The description above the tags. */
  comment: string;
}

function readTags(node: ts.Node): Tags {
  const tags: Tags = { text: new Map(), type: undefined, comment: '' };
  for (const entry of ts.getJSDocCommentsAndTags(node)) {
    if (!ts.isJSDoc(entry)) continue;
    tags.comment = ts.getTextOfJSDocComment(entry.comment) ?? '';
    for (const tag of entry.tags ?? []) {
      if (ts.isJSDocTypeTag(tag)) tags.type = tag.typeExpression.type;
      const text = ts.getTextOfJSDocComment(tag.comment) ?? '';
      tags.text.set(tag.tagName.text.toLowerCase(), text.trim());
    }
  }
  return tags;
}

/** `[0, 10]`, or `[0]` for only a minimum. */
function parseRange(text = ''): (number | undefined)[] {
  const parts = text.replace(/[[\]]/g, '').split(',');
  return parts.map((part) => (part.trim() === '' ? undefined : Number(part)));
}

/** The step, or one derived from the precision: 2 decimals, or 0.01 written directly. */
function stepFrom(step: unknown, precision: unknown): number | undefined {
  if (Number(step) > 0) return Number(step);
  if (precision === undefined || precision === '') return undefined;
  const p = Number(precision);
  return Number.isInteger(p) ? Number((10 ** -p).toFixed(10)) : p;
}

/** `@default` documents the value of attributes that are accessors and have no initializer. */
function parseDefaultTag(text: string | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text.replace(/^(['"`])(.*)\1$/, '$2');
  }
}

// --- Syntax helpers ------------------------------------------------------------------------

/** Drops parentheses, type assertions and `Object.freeze()`. */
function unwrap(expression: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
  ) {
    return unwrap(expression.expression);
  }
  if (ts.isCallExpression(expression) && lastName(expression.expression) === 'freeze') {
    const [frozen] = expression.arguments;
    if (frozen) return unwrap(frozen);
  }
  return expression;
}

/** Looks through parentheses and JSDoc's `?Type`, `!Type` and `Type=`. */
function innerType(node: ts.TypeNode): ts.TypeNode | undefined {
  if (ts.isParenthesizedTypeNode(node) || ts.isJSDocOptionalType(node)) return node.type;
  if (ts.isJSDocNullableType(node) || ts.isJSDocNonNullableType(node)) return node.type;
  return undefined;
}

/** `Script` for both `Script` and `pc.Script`. */
function lastName(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text;
  return ts.isPropertyAccessExpression(expression) ? expression.name.text : undefined;
}

function entityName(name: ts.EntityName): string {
  return ts.isIdentifier(name) ? name.text : name.right.text;
}

type CloneCall = ts.CallExpression & { expression: ts.PropertyAccessExpression };

/** `Vec3.UP.clone()` */
function isCloneCall(node: ts.Expression): node is CloneCall {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  return node.expression.name.text === 'clone';
}

function baseClass(node: ClassNode): ts.Expression | undefined {
  const clause = node.heritageClauses?.find((c) => c.token === ts.SyntaxKind.ExtendsKeyword);
  return clause?.types[0]?.expression;
}

/** The name that a file exports a class by. Undefined if other files cannot import it. */
function exportedName(file: ScriptFile, node: ClassNode): string | undefined {
  const variable = ts.isVariableDeclaration(node.parent) ? node.parent : undefined;
  const statement = variable ? variable.parent.parent : node;
  if (ts.isSourceFile(statement.parent) && hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
    if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) return 'default';
    return className(node);
  }
  for (const [name, target] of file.exports) {
    if (!/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name)) continue; // `export { A as 'a b' }`
    if ('node' in target && target.node === node) return name;
    if (!('local' in target)) continue;
    const local = file.declarations.get(target.local);
    if (local && asClass(local) === node) return name;
  }
  return undefined;
}

function describeClass(
  name: string,
  exportedAs: string,
  chain: readonly Located<ClassNode>[],
): ScriptSource {
  const { file, node } = chain.at(-1)!;
  const hasParameters = ts.getEffectiveTypeParameterDeclarations(node).length > 0;
  return {
    name,
    path: file.path,
    class: {
      exportedAs,
      isType: ts.isClassDeclaration(node) && !hasParameters,
      chain: chain.map((item) => ({ path: item.file.path, name: className(item.node) })),
    },
  };
}

function asClass(node: Declaration): ClassNode | undefined {
  if (ts.isClassLike(node)) return node;
  const value = ts.isVariableDeclaration(node) ? node.initializer : undefined;
  return value && ts.isClassExpression(value) ? value : undefined;
}

function isValueMember(node: ts.ClassElement): node is ValueMember & ts.ClassElement {
  return ts.isPropertyDeclaration(node) || ts.isAccessor(node);
}

/** A TypeScript enum, or an object marked with `@enum`. */
function isEnum(node: Declaration): boolean {
  return ts.isEnumDeclaration(node) || ts.getJSDocEnumTag(node) !== undefined;
}

function declaredType(member: ValueMember): ts.TypeNode | undefined {
  return ts.isSetAccessor(member) ? member.parameters[0]?.type : member.type;
}

function memberName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isNumericLiteral(name)) return name.text;
  return ts.isStringLiteralLike(name) ? name.text : undefined;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  return node.modifiers?.some((m) => m.kind === kind) ?? false;
}

function isStatic(node: ts.Node): boolean {
  return hasModifier(node, ts.SyntaxKind.StaticKeyword);
}

function isAssignment(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken;
}

function isNullish(node: ts.TypeNode): boolean {
  if (node.kind === ts.SyntaxKind.UndefinedKeyword) return true;
  return ts.isLiteralTypeNode(node) && node.literal.kind === ts.SyntaxKind.NullKeyword;
}

function literalTypeValue(node: ts.TypeNode): unknown {
  if (!ts.isLiteralTypeNode(node)) return undefined;
  const { literal } = node;
  if (ts.isStringLiteral(literal)) return literal.text;
  return ts.isNumericLiteral(literal) ? Number(literal.text) : undefined;
}

function calculate(operator: ts.SyntaxKind, a: unknown, b: unknown): number | undefined {
  if (typeof a !== 'number' || typeof b !== 'number') return undefined;
  switch (operator) {
    case ts.SyntaxKind.PlusToken:
      return a + b;
    case ts.SyntaxKind.MinusToken:
      return a - b;
    case ts.SyntaxKind.AsteriskToken:
      return a * b;
    case ts.SyntaxKind.SlashToken:
      return a / b;
    default:
      return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
