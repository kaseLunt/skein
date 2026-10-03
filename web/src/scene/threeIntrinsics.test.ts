import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

/*
 * The scene's own canvas (`SkeinCanvas.tsx`, Task 7a) registers only the three.js classes the scene writes as JSX, so the
 * bundle leaves out the rest of three's core: r3f's own `Canvas` registers the whole THREE namespace (`extend(THREE)`),
 * and nothing it registers can be shaken out. A tag the canvas does not register throws when the scene mounts, in dev
 * and in the built app alike ("R3F: X is not part of the THREE namespace"). These checks find one first, in the source,
 * read with TypeScript's parser (a regular expression would take `useState<number>` for a tag).
 */

const SRC = fileURLToPath(new URL('..', import.meta.url));
const CANVAS = 'scene/SkeinCanvas.tsx';
const FIBER = '@react-three/fiber';

/** Every script under src/ except tests and the WASM package, relative to src/ with `/`. */
function scripts(dir = ''): string[] {
  return readdirSync(join(SRC, dir)).flatMap((name) => {
    const path = dir ? `${dir}/${name}` : name;
    if (statSync(join(SRC, path)).isDirectory()) return name === 'wasm' ? [] : scripts(path);
    return /\.tsx?$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}
const parse = (file: string, text = readFileSync(file, 'utf8')) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const source = (path: string) => parse(join(SRC, path));

/** Every node under `node`, itself first. */
function nodes(node: ts.Node, out: ts.Node[] = []): ts.Node[] {
  out.push(node);
  ts.forEachChild(node, (child) => void nodes(child, out));
  return out;
}
const lineOf = (node: ts.Node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;

/** The lowercase JSX tags a file writes, each with where it stands. */
function intrinsics(path: string): { tag: string; at: string }[] {
  return nodes(source(path)).flatMap((n) =>
    (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName) && /^[a-z]/.test(n.tagName.text)
      ? [{ tag: n.tagName.text, at: `${path}:${lineOf(n)}` }]
      : [],
  );
}

/** React's own DOM and SVG tags: the members of `JSX.IntrinsicElements` in `@types/react` (r3f's tags are declared apart). */
const DOM_TAGS: ReadonlySet<string> = new Set(
  nodes(parse(join(SRC, '../node_modules/@types/react/index.d.ts'))).flatMap((n) =>
    ts.isInterfaceDeclaration(n) && n.name.text === 'IntrinsicElements' ? n.members.flatMap((m) => (m.name && ts.isIdentifier(m.name) ? [m.name.text] : [])) : [],
  ),
);
/** three.js's classes as JSX tags (r3f's catalogue key with its first letter lowered): `<line>` is `THREE.Line`. */
const THREE_TAGS: ReadonlySet<string> = new Set(
  Object.entries(THREE).flatMap(([name, value]) => (/^[A-Z]/.test(name) && typeof value === 'function' ? [name[0].toLowerCase() + name.slice(1)] : [])),
);

/** The import declarations in a file that name `module`. */
const importsOf = (path: string, module: string) =>
  source(path).statements.filter((s): s is ts.ImportDeclaration => ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === module);
/** The names a file imports from `module`, as the module exports them (`Canvas` for `Canvas as C`). */
const namesFrom = (path: string, module: string) =>
  importsOf(path, module).flatMap((d) => {
    const b = d.importClause?.namedBindings;
    return b && ts.isNamedImports(b) ? b.elements.map((e) => (e.propertyName ?? e.name).text) : [];
  });

/**
 * The tags `SkeinCanvas.tsx` registers, read from its one `extend({ … })`: each key with its first letter lowered, as r3f
 * looks a tag up. Each must be three's own class under its own name, imported from `three`.
 */
function registered(): Set<string> {
  const file = source(CANVAS);
  const local = importsOf(CANVAS, FIBER).flatMap((d) => {
    const b = d.importClause?.namedBindings;
    return b && ts.isNamedImports(b) ? b.elements.filter((e) => (e.propertyName ?? e.name).text === 'extend').map((e) => e.name.text) : [];
  });
  expect(local, `${CANVAS} imports r3f's extend once`).toHaveLength(1);
  const calls = nodes(file).filter((n): n is ts.CallExpression => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === local[0]);
  expect(calls, `${CANVAS} calls extend once`).toHaveLength(1);
  const [arg] = calls[0].arguments;
  expect(arg && ts.isObjectLiteralExpression(arg), 'extend takes an object of named classes, never the THREE namespace').toBe(true);
  const fromThree = new Set(namesFrom(CANVAS, 'three'));
  const keys = (arg as ts.ObjectLiteralExpression).properties.map((p) => {
    expect(ts.isShorthandPropertyAssignment(p), `extend's ${p.getText()} names a class imported from three, under its own name`).toBe(true);
    const name = (p as ts.ShorthandPropertyAssignment).name.text;
    expect(fromThree.has(name), `${name} is imported from three`).toBe(true);
    return name[0].toLowerCase() + name.slice(1);
  });
  return new Set(keys);
}

/**
 * The three.js tags the app writes: every lowercase tag that is not one of React's DOM or SVG tags, and, in the scene's
 * files (where the canvas's tree lives), every tag that names a three.js class even where it is an SVG or HTML tag too
 * (`line`, `path`, `audio`, `source`): r3f reads `<line>` in the canvas's tree as `THREE.Line`.
 */
const threeUses = () =>
  scripts()
    .filter((path) => path.endsWith('.tsx'))
    .flatMap((path) => intrinsics(path).filter(({ tag }) => !DOM_TAGS.has(tag) || (path.startsWith('scene/') && THREE_TAGS.has(tag))));

describe("the scene's canvas registers only the three.js classes its JSX writes (Task 7a)", () => {
  test("React's DOM and SVG tags are read from its types, and three's classes from three", () => {
    for (const tag of ['div', 'main', 'canvas', 'button', 'svg', 'path', 'polyline', 'rect']) expect(DOM_TAGS.has(tag), tag).toBe(true);
    for (const tag of ['mesh', 'group', 'instancedMesh', 'primitive', 'lineSegments']) expect(DOM_TAGS.has(tag), tag).toBe(false);
    expect(DOM_TAGS.size).toBeGreaterThan(150);
    // The four names both read, which only the scene's files take as three's.
    expect([...DOM_TAGS].filter((t) => THREE_TAGS.has(t)).sort()).toEqual(['audio', 'line', 'path', 'source']);
  });

  test('every three.js tag the app writes as JSX is one the canvas registers, or primitive (an object of its own)', () => {
    const known = registered();
    expect(threeUses().filter(({ tag }) => tag !== 'primitive' && !known.has(tag))).toEqual([]);
  });

  test('and the canvas registers no class the JSX does not write (each one kept in the bundle for nothing)', () => {
    const used = new Set(threeUses().map((u) => u.tag));
    expect([...registered()].filter((tag) => !used.has(tag))).toEqual([]);
  });

  test('extend is imported in SkeinCanvas.tsx alone, so nothing registers more (extend(THREE) anywhere undoes the saving)', () => {
    expect(scripts().filter((path) => namesFrom(path, FIBER).includes('extend'))).toEqual([CANVAS]);
  });

  test("no file renders r3f's own Canvas, which registers all of three; the scene renders SkeinCanvas", () => {
    const whole = scripts().flatMap((path) =>
      importsOf(path, FIBER).flatMap((d) => {
        const b = d.importClause?.namedBindings;
        return d.importClause?.name || (b && ts.isNamespaceImport(b)) ? [`${path}: ${d.getText()}`] : [];
      }),
    );
    expect(whole, 'r3f is imported by name only').toEqual([]);
    expect(scripts().filter((path) => namesFrom(path, FIBER).includes('Canvas'))).toEqual([]);
    const reexports = scripts().filter((path) =>
      source(path).statements.some((s) => ts.isExportDeclaration(s) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === FIBER),
    );
    expect(reexports, 'nothing re-exports from r3f').toEqual([]);
    expect(nodes(source('scene/Scene.tsx')).some((n) => ts.isJsxOpeningElement(n) && n.tagName.getText() === 'SkeinCanvas')).toBe(true);
  });
});
