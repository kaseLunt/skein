import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

/*
 * The scene's own canvas (`SkeinCanvas.tsx`, Task 7a) registers only the three.js classes the scene writes as JSX, so the
 * bundle leaves out the rest of three's core: r3f's own `Canvas` registers the whole THREE namespace (`extend(THREE)`).
 * A tag the canvas does not register throws when the scene mounts, in dev and in the built app alike ("R3F: X is not
 * part of the THREE namespace"). These checks find one first, in the source, read with TypeScript's parser (a regular
 * expression would take `useState<number>` for a tag). The build's own check (`bundleCheck.ts`, `no-whole-three`) catches
 * whatever brings the whole catalogue back by another road.
 *
 * The rules, each with its fixture below (the review's M-6):
 * - The canvas's tree is what `Scene.tsx` renders inside `<SkeinCanvas>`, followed through the components it renders and
 *   the `use…` hooks it calls, into the declarations that define them, wherever they live (`LabelDriver` is in `ui/`).
 *   Every lowercase tag there is three's (r3f has no DOM, so `<line>` is `THREE.Line` and `<div>` throws). Elsewhere,
 *   every lowercase tag that is not one of React's DOM or SVG tags is three's.
 * - A tag is a lowercase JSX tag, React's `createElement('tag')` (as imported, aliased or through the namespace), or a
 *   capitalized JSX tag held in a variable assigned a string (`const Tag = 'mesh'; <Tag />`). r3f's `three` prefix is
 *   read as r3f reads it (`<threeLine>` is `line` unless `ThreeLine` is registered).
 * - Every three tag is registered or is `primitive`, and every registered class is written.
 * - `extend` is called once, in `SkeinCanvas.tsx` alone, with three's classes by their own names.
 * - No file imports r3f's `Canvas` (aliased too), imports r3f whole or lazily, or re-exports from r3f.
 * - No context is read inside the canvas (`useContext`, `use` on a context, `<X.Consumer>`): r3f's bridge, which carried
 *   context into its root, is gone (the review's M-4).
 * Out of reach, and caught by the smoke suite's load (a missing class throws as the scene mounts): a tag computed at run
 * time or passed in a prop, and components reached other than by JSX or a `use…` call (a render prop, a function that
 * returns JSX).
 */

const SRC = fileURLToPath(new URL('..', import.meta.url));
const CANVAS = 'scene/SkeinCanvas.tsx';
const SCENE = 'scene/Scene.tsx';
const FIBER = '@react-three/fiber';

/** Scripts by their path under src/, with `/`. */
type Sources = Readonly<Record<string, string>>;

/** Every script under src/ except tests and the WASM package. */
function repoSources(dir = '', out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(join(SRC, dir))) {
    const path = dir ? `${dir}/${name}` : name;
    if (statSync(join(SRC, path)).isDirectory()) {
      if (name !== 'wasm') repoSources(path, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\.ts$/.test(name)) out[path] = readFileSync(join(SRC, path), 'utf8');
  }
  return out;
}

const parsed = new WeakMap<Sources, Map<string, ts.SourceFile>>();
function file(sources: Sources, path: string): ts.SourceFile {
  const cache = parsed.get(sources) ?? new Map<string, ts.SourceFile>();
  parsed.set(sources, cache);
  let f = cache.get(path);
  if (!f) {
    if (!(path in sources)) throw new Error(`no source ${path}`);
    f = ts.createSourceFile(path, sources[path], ts.ScriptTarget.Latest, true, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    cache.set(path, f);
  }
  return f;
}
/** Every node under `node`, itself first. */
function nodes(node: ts.Node, out: ts.Node[] = []): ts.Node[] {
  out.push(node);
  ts.forEachChild(node, (child) => void nodes(child, out));
  return out;
}
const at = (path: string, node: ts.Node) => `${path}:${node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
const lowerFirst = (name: string) => name[0].toLowerCase() + name.slice(1);
const isTag = (n: ts.Node): n is ts.JsxOpeningElement | ts.JsxSelfClosingElement => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n);

/** The import declarations of a file from `module`. */
const importsOf = (f: ts.SourceFile, module: string) =>
  f.statements.filter((s): s is ts.ImportDeclaration => ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === module);
/** A file's named imports from `module`: each local name, with the name the module exports it as. */
function namedFrom(f: ts.SourceFile, module: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of importsOf(f, module)) {
    const b = d.importClause?.namedBindings;
    if (b && ts.isNamedImports(b)) for (const e of b.elements) out.set(e.name.text, (e.propertyName ?? e.name).text);
  }
  return out;
}
/** A file's whole-module imports from `module`: the default's and the namespace's local names. */
const wholeFrom = (f: ts.SourceFile, module: string) =>
  importsOf(f, module).flatMap((d) => {
    const b = d.importClause?.namedBindings;
    return [...(d.importClause?.name ? [d.importClause.name.text] : []), ...(b && ts.isNamespaceImport(b) ? [b.name.text] : [])];
  });

/** React's own DOM and SVG tags: the members of `JSX.IntrinsicElements` in `@types/react` (r3f's tags are declared apart). */
const DOM_TAGS: ReadonlySet<string> = new Set(
  nodes(ts.createSourceFile('react.d.ts', readFileSync(join(SRC, '../node_modules/@types/react/index.d.ts'), 'utf8'), ts.ScriptTarget.Latest, true)).flatMap((n) =>
    ts.isInterfaceDeclaration(n) && n.name.text === 'IntrinsicElements' ? n.members.flatMap((m) => (m.name && ts.isIdentifier(m.name) ? [m.name.text] : [])) : [],
  ),
);

/**
 * The tags `SkeinCanvas.tsx` registers, read from its one `extend({ … })`: each key with its first letter lowered, as r3f
 * looks a tag up, and what is wrong with the call.
 */
function registered(sources: Sources): { tags: Set<string>; problems: string[] } {
  const f = file(sources, CANVAS);
  const problems: string[] = [];
  const extend = [...namedFrom(f, FIBER)].filter(([, exported]) => exported === 'extend').map(([local]) => local);
  const calls = nodes(f).filter((n): n is ts.CallExpression => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && extend.includes(n.expression.text));
  if (calls.length !== 1) problems.push(`${CANVAS} calls r3f's extend ${calls.length} times, not once`);
  const three = namedFrom(f, 'three');
  const tags = new Set<string>();
  for (const call of calls) {
    const [arg] = call.arguments;
    if (!arg || !ts.isObjectLiteralExpression(arg)) {
      problems.push(`${at(CANVAS, call)}: extend takes an object of three's classes by name, not ${arg?.getText() ?? 'nothing'}`);
      continue;
    }
    for (const p of arg.properties) {
      // Shorthand, and imported from three under its own name: `Mesh as Group` would register a Mesh as `group`.
      if (ts.isShorthandPropertyAssignment(p) && three.get(p.name.text) === p.name.text) tags.add(lowerFirst(p.name.text));
      else problems.push(`${at(CANVAS, p)}: ${p.getText()} is not one of three's classes under its own name (shorthand, imported from three with no alias)`);
    }
  }
  return { tags, problems };
}

/** A part of the canvas's tree: a declaration (a component or a hook), or one of `<SkeinCanvas>`'s children in Scene. */
interface Scope {
  path: string;
  name: string;
  node: ts.Node;
}
/** The module a relative import names, among the sources. */
function resolve(sources: Sources, from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), specifier));
  return [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find((p) => p in sources) ?? null;
}
/** The top-level declaration of `name` in a file: a function, or a variable (a `memo(…)`, an arrow, a store's hook). */
const declared = (f: ts.SourceFile, name: string) =>
  f.statements.find(
    (s) => (ts.isFunctionDeclaration(s) && s.name?.text === name) || (ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name)),
  );
/** Where `name`, used in `path`, is declared: in the same file, or in the source file it is imported from by name. */
function declaration(sources: Sources, path: string, name: string): Scope | null {
  const f = file(sources, path);
  const here = declared(f, name);
  if (here) return { path, name, node: here };
  for (const d of f.statements) {
    if (!ts.isImportDeclaration(d) || !ts.isStringLiteral(d.moduleSpecifier)) continue;
    const b = d.importClause?.namedBindings;
    const e = b && ts.isNamedImports(b) ? b.elements.find((x) => x.name.text === name) : undefined;
    const target = e && resolve(sources, path, d.moduleSpecifier.text);
    if (!e || !target) continue;
    const exported = (e.propertyName ?? e.name).text;
    const there = declared(file(sources, target), exported);
    if (there) return { path: target, name: exported, node: there };
  }
  return null;
}
/** The canvas's tree: `<SkeinCanvas>`'s children in Scene, and every component and `use…` hook they reach, transitively. */
function canvasScopes(sources: Sources): Scope[] {
  const scopes: Scope[] = nodes(file(sources, SCENE))
    .filter((n): n is ts.JsxElement => ts.isJsxElement(n) && n.openingElement.tagName.getText() === 'SkeinCanvas')
    .flatMap((n) => n.children.map((node) => ({ path: SCENE, name: 'SkeinCanvas children', node })));
  const seen = new Set<string>();
  for (let i = 0; i < scopes.length; i++) {
    const { path, node } = scopes[i];
    for (const n of nodes(node)) {
      const name =
        isTag(n) && ts.isIdentifier(n.tagName) && /^[A-Z]/.test(n.tagName.text)
          ? n.tagName.text
          : ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^use[A-Z]/.test(n.expression.text)
            ? n.expression.text
            : null;
      const found = name && declaration(sources, path, name);
      if (!found || seen.has(`${found.path}#${found.name}`)) continue;
      seen.add(`${found.path}#${found.name}`);
      scopes.push(found);
    }
  }
  return scopes;
}

/** A tag written somewhere, and whether it stands in the canvas's tree. */
interface Use {
  tag: string;
  at: string;
  inCanvas: boolean;
}
/** Every tag the sources write: lowercase JSX tags, React's `createElement('…')`, and JSX tags held in a string variable. */
function tagUses(sources: Sources, scopes: readonly Scope[]): Use[] {
  return Object.keys(sources).flatMap((path) => {
    const f = file(sources, path);
    const create = [...namedFrom(f, 'react')].filter(([, exported]) => exported === 'createElement').map(([local]) => local);
    const react = wholeFrom(f, 'react');
    const held = new Map(
      nodes(f).flatMap((n) => (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isStringLiteralLike(n.initializer) ? [[n.name.text, n.initializer.text] as const] : [])),
    );
    const inside = scopes.filter((s) => s.path === path).map((s) => s.node);
    const inCanvas = (n: ts.Node) => inside.some((s) => n.getStart() >= s.getStart() && n.end <= s.end);
    return nodes(f).flatMap((n) => {
      let tag: string | undefined;
      if (isTag(n) && ts.isIdentifier(n.tagName)) tag = /^[a-z]/.test(n.tagName.text) ? n.tagName.text : held.get(n.tagName.text);
      else if (ts.isCallExpression(n) && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) {
        const callee = n.expression;
        const isCreate =
          (ts.isIdentifier(callee) && create.includes(callee.text)) ||
          (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createElement' && ts.isIdentifier(callee.expression) && react.includes(callee.expression.text));
        if (isCreate) tag = n.arguments[0].text;
      }
      return tag !== undefined && /^[a-z]/.test(tag) ? [{ tag, at: at(path, n), inCanvas: inCanvas(n) }] : [];
    });
  });
}

/** The three tags written that the canvas does not register (`at <tag>`), and the registered classes no JSX writes. */
function catalogue(sources: Sources): { unregistered: string[]; unused: string[] } {
  const { tags } = registered(sources);
  const uses = tagUses(sources, canvasScopes(sources))
    .filter((u) => u.inCanvas || !DOM_TAGS.has(u.tag))
    // r3f's own reading: the tag as written if registered, else without its `three` prefix.
    .map((u) => ({ ...u, tag: tags.has(u.tag) ? u.tag : u.tag.replace(/^three([A-Z])/, (_, c: string) => c.toLowerCase()) }));
  return {
    unregistered: uses.filter((u) => u.tag !== 'primitive' && !tags.has(u.tag)).map((u) => `${u.at} <${u.tag}>`),
    unused: [...tags].filter((tag) => !uses.some((u) => u.tag === tag)),
  };
}

/** Every road back to r3f's own `Canvas` or to its `extend` elsewhere, and a Scene that renders no `SkeinCanvas`. */
function fiberRoads(sources: Sources): string[] {
  const roads = Object.keys(sources).flatMap((path) => {
    const f = file(sources, path);
    const out = importsOf(f, FIBER).flatMap((d) => {
      const b = d.importClause?.namedBindings;
      return d.importClause?.name || (b && ts.isNamespaceImport(b)) ? [`${at(path, d)}: imports r3f whole`] : [];
    });
    for (const [local, exported] of namedFrom(f, FIBER)) {
      if (exported === 'Canvas') out.push(`${path}: imports r3f's Canvas${local === exported ? '' : ` as ${local}`}`);
      if (exported === 'extend' && path !== CANVAS) out.push(`${path}: imports r3f's extend`);
    }
    for (const n of nodes(f)) {
      if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && n.moduleSpecifier.text === FIBER) out.push(`${at(path, n)}: re-exports from r3f`);
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]) && n.arguments[0].text === FIBER)
        out.push(`${at(path, n)}: imports r3f lazily`);
    }
    return out;
  });
  const rendered = nodes(file(sources, SCENE)).some((n) => ts.isJsxOpeningElement(n) && n.tagName.getText() === 'SkeinCanvas');
  return rendered ? roads : [...roads, `${SCENE}: renders no SkeinCanvas`];
}

/** Every context read in the canvas's tree: `useContext`, `use` on a context the sources create, and `<X.Consumer>`. */
function contextReads(sources: Sources): string[] {
  const contexts = new Set(
    Object.keys(sources).flatMap((path) =>
      nodes(file(sources, path)).flatMap((n) =>
        ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isCallExpression(n.initializer) && /(^|\.)createContext$/.test(n.initializer.expression.getText()) ? [n.name.text] : [],
      ),
    ),
  );
  const reads = new Set<string>();
  for (const { path, node } of canvasScopes(sources)) {
    const f = file(sources, path);
    const named = namedFrom(f, 'react');
    const react = wholeFrom(f, 'react');
    const hook = (callee: ts.Expression): string | null =>
      ts.isIdentifier(callee) && named.has(callee.text)
        ? named.get(callee.text)!
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && react.includes(callee.expression.text)
          ? callee.name.text
          : null;
    for (const n of nodes(node)) {
      if (ts.isCallExpression(n)) {
        const name = hook(n.expression);
        const [arg] = n.arguments;
        if (name === 'useContext' || (name === 'use' && arg && ts.isIdentifier(arg) && contexts.has(arg.text))) reads.add(`${at(path, n)}: ${n.getText()}`);
      }
      if (isTag(n) && ts.isPropertyAccessExpression(n.tagName) && n.tagName.name.text === 'Consumer') reads.add(`${at(path, n)}: <${n.tagName.getText()}>`);
    }
  }
  return [...reads];
}

// --- The rules on sources made for them -------------------------------------------------------------------------------

/** A canvas file registering `classes`, which renders its own DOM (never the canvas's tree). */
const canvasFile = (classes = 'Group, Mesh') =>
  `import { extend } from '@react-three/fiber';\nimport { ${classes} } from 'three';\nextend({ ${classes} });\nexport function SkeinCanvas() {\n  return <div><canvas /></div>;\n}\n`;
/** A Scene rendering `inside` in its canvas, with `imports`. */
const sceneFile = (inside: string, imports = '') =>
  `import { SkeinCanvas } from './SkeinCanvas';\n${imports}\nexport function Scene() {\n  return <main><SkeinCanvas>${inside}</SkeinCanvas></main>;\n}\n`;
/** The sources: the canvas file, Scene, and `more`. */
const world = (scene: string, more: Record<string, string> = {}, canvas = canvasFile()): Sources => ({ [CANVAS]: canvas, [SCENE]: scene, ...more });
/** A layer file: `body` inside a component `name`, imported into Scene as `../layers/name`. */
const layer = (name: string, body: string, head = '') => `${head}\nexport function ${name}() {\n  ${body}\n}\n`;

describe('the guard’s rules, on sources made for each (Task 7a review M-2, M-6)', () => {
  test('a tag the canvas does not register is caught in the canvas’s tree and anywhere it is no DOM tag; registered tags and primitive pass', () => {
    const ok = world(sceneFile('<Layer />', "import { Layer } from '../layers/Layer';"), {
      'layers/Layer.tsx': layer('Layer', 'return <group><mesh /><primitive object={{}} /></group>;'),
    });
    expect(catalogue(ok)).toEqual({ unregistered: [], unused: [] });
    const missing = world(sceneFile('<Layer />', "import { Layer } from '../layers/Layer';"), {
      'layers/Layer.tsx': layer('Layer', 'return <group><mesh /><lineSegments /></group>;'),
      'ui/Elsewhere.tsx': layer('Elsewhere', 'return <points />;'),
    });
    expect(catalogue(missing).unregistered).toEqual(['layers/Layer.tsx:3 <lineSegments>', 'ui/Elsewhere.tsx:3 <points>']);
  });

  test('the canvas’s tree is what Scene renders inside SkeinCanvas, through components and hooks, wherever declared: there an SVG or HTML name is three’s too', () => {
    // LabelDriver renders inside the canvas from ui/; LabelLayer, beside it, renders the DOM.
    const sources = world(sceneFile('<Layer /><LabelDriver />', "import { Layer } from '../layers/Layer';\nimport { LabelDriver } from '../ui/LabelLayer';"), {
      'layers/Layer.tsx': layer('Layer', 'useTail();\n  return <group><mesh /></group>;', "import { useTail } from './tail';"),
      'layers/tail.tsx': layer('useTail', 'return <audio />;'),
      'ui/LabelLayer.tsx': `${layer('LabelDriver', 'return <line />;')}${layer('LabelLayer', 'return <svg><path d="M0 0" /><line /></svg>;')}`,
      'ui/Icon.tsx': layer('Icon', 'return <svg><line /><path d="M0 0" /></svg>;'),
      'layers/Html.tsx': layer('Html', 'return <div />;'),
    });
    expect(canvasScopes(sources).map((s) => `${s.path}#${s.name}`)).toEqual([
      'scene/Scene.tsx#SkeinCanvas children',
      'scene/Scene.tsx#SkeinCanvas children',
      'layers/Layer.tsx#Layer',
      'ui/LabelLayer.tsx#LabelDriver',
      'layers/tail.tsx#useTail',
    ]);
    expect(catalogue(sources).unregistered).toEqual(['layers/tail.tsx:3 <audio>', 'ui/LabelLayer.tsx:3 <line>']);
    // A DOM tag inside the canvas is no DOM there: r3f looks it up and throws.
    const html = world(sceneFile('<Html />', "import { Html } from '../layers/Html';"), { 'layers/Html.tsx': layer('Html', 'return <group><div /></group>;') });
    expect(catalogue(html).unregistered).toEqual(['layers/Html.tsx:3 <div>']);
  });

  test('createElement with a tag, as imported, aliased or through React, and a tag held in a variable are tags; document.createElement is not', () => {
    const sources = world(sceneFile('<Layer />', "import { Layer } from '../layers/Layer';"), {
      'layers/Layer.tsx': layer(
        'Layer',
        "const Tag = 'lineSegments';\n  document.createElement('canvas');\n  return [createElement('points'), h('sprite'), React.createElement('lineLoop'), <Tag key=\"t\" />];",
        "import * as React from 'react';\nimport { createElement, createElement as h } from 'react';",
      ),
    });
    expect(catalogue(sources).unregistered.map((u) => u.split(' ')[1]).sort()).toEqual(['<lineLoop>', '<lineSegments>', '<points>', '<sprite>']);
  });

  test("r3f's three prefix is read as r3f reads it: <threeLine> is line, passing when Line is registered", () => {
    const scene = sceneFile('<Layer />', "import { Layer } from '../layers/Layer';");
    const more = { 'layers/Layer.tsx': layer('Layer', 'return <group><mesh /><threeLine /></group>;') };
    expect(catalogue(world(scene, more, canvasFile('Group, Line, Mesh')))).toEqual({ unregistered: [], unused: [] });
    expect(catalogue(world(scene, more)).unregistered).toEqual(['layers/Layer.tsx:3 <line>']);
  });

  test('extend: once, in SkeinCanvas.tsx alone, with three’s classes by their own names; a class registered and never written is caught', () => {
    const scene = sceneFile('<group><mesh /></group>');
    expect(registered(world(scene)).problems).toEqual([]);
    const alias = "import { extend } from '@react-three/fiber';\nimport { Mesh as Group, Group as G, Mesh } from 'three';\nextend({ Group, Mesh });\n";
    expect(registered(world(scene, {}, alias)).problems).toEqual(["scene/SkeinCanvas.tsx:3: Group is not one of three's classes under its own name (shorthand, imported from three with no alias)"]);
    const keyed = "import { extend } from '@react-three/fiber';\nimport { Group, Mesh } from 'three';\nextend({ Group: Mesh, Mesh });\n";
    expect(registered(world(scene, {}, keyed)).problems).toHaveLength(1);
    const whole = "import { extend } from '@react-three/fiber';\nimport * as THREE from 'three';\nextend(THREE);\n";
    expect(registered(world(scene, {}, whole)).problems).toEqual(["scene/SkeinCanvas.tsx:3: extend takes an object of three's classes by name, not THREE"]);
    const twice = "import { extend } from '@react-three/fiber';\nimport { Group, Mesh } from 'three';\nextend({ Group });\nextend({ Mesh });\n";
    expect(registered(world(scene, {}, twice)).problems).toEqual(["scene/SkeinCanvas.tsx calls r3f's extend 2 times, not once"]);
    expect(catalogue(world(scene, {}, canvasFile('Group, Mesh, Points'))).unused).toEqual(['points']);
  });

  test("every road back to r3f's Canvas is caught: by name or alias, r3f whole, lazily, re-exported, extend elsewhere, a Scene without SkeinCanvas", () => {
    const scene = sceneFile('<group><mesh /></group>');
    expect(fiberRoads(world(scene))).toEqual([]);
    const roads = world(sceneFile('<group />').replace('<SkeinCanvas>', '<C>').replace('</SkeinCanvas>', '</C>'), {
      'a.ts': "import { Canvas as C } from '@react-three/fiber';",
      'b.ts': "import * as Fiber from '@react-three/fiber';",
      'c.ts': "import Fiber from '@react-three/fiber';",
      'd.ts': "export const Lazy = () => import('@react-three/fiber');",
      'e.ts': "export * from '@react-three/fiber';",
      'f.ts': "export { Canvas } from '@react-three/fiber';",
      'g.ts': "import { extend } from '@react-three/fiber';",
    });
    expect(fiberRoads(roads)).toEqual([
      "a.ts: imports r3f's Canvas as C",
      'b.ts:1: imports r3f whole',
      'c.ts:1: imports r3f whole',
      'd.ts:1: imports r3f lazily',
      'e.ts:1: re-exports from r3f',
      'f.ts:1: re-exports from r3f',
      "g.ts: imports r3f's extend",
      'scene/Scene.tsx: renders no SkeinCanvas',
    ]);
  });

  test('a context read in the canvas’s tree is caught (useContext, use on a context, a Consumer), through a hook too; outside it, and use on a promise, pass', () => {
    const sources = world(sceneFile('<Layer />', "import { Layer } from '../layers/Layer';"), {
      'ui/theme.ts': "import { createContext } from 'react';\nexport const Theme = createContext(1);",
      'ui/useTheme.ts': "import { useContext } from 'react';\nimport { Theme } from './theme';\nexport function useTheme() {\n  return useContext(Theme);\n}",
      'layers/Layer.tsx': layer(
        'Layer',
        'useTheme();\n  use(Theme);\n  use(loading);\n  React.useContext(Theme);\n  return <Theme.Consumer>{() => null}</Theme.Consumer>;',
        "import * as React from 'react';\nimport { use } from 'react';\nimport { Theme } from '../ui/theme';\nimport { useTheme } from '../ui/useTheme';\nconst loading = Promise.resolve();",
      ),
      'ui/Panel.tsx': layer('Panel', 'useContext(Theme);\n  return null;', "import { useContext } from 'react';\nimport { Theme } from './theme';"),
    });
    expect(contextReads(sources).sort()).toEqual(
      ['layers/Layer.tsx:8: use(Theme)', 'layers/Layer.tsx:10: React.useContext(Theme)', 'layers/Layer.tsx:11: <Theme.Consumer>', 'ui/useTheme.ts:4: useContext(Theme)'].sort(),
    );
  });
});

// --- The rules on the app ---------------------------------------------------------------------------------------------

describe("the scene's canvas registers only the three.js classes its JSX writes (Task 7a)", () => {
  const app = repoSources();

  test("React's DOM and SVG tags are read from its types", () => {
    for (const tag of ['div', 'main', 'canvas', 'button', 'svg', 'path', 'polyline', 'rect', 'line', 'audio']) expect(DOM_TAGS.has(tag), tag).toBe(true);
    for (const tag of ['mesh', 'group', 'instancedMesh', 'primitive', 'lineSegments']) expect(DOM_TAGS.has(tag), tag).toBe(false);
    expect(DOM_TAGS.size).toBeGreaterThan(150);
  });

  test("the canvas's tree, as Scene renders it: every layer, and LabelDriver from ui/", () => {
    const parts = new Set(canvasScopes(app).map((s) => `${s.path}#${s.name}`));
    for (const part of ['FrameDriver', 'CameraRig', 'RenderPacer', 'ContextTerrain', 'Terrain', 'Roads', 'Areas', 'Boundary', 'Footprint', 'TruthLens', 'Trails', 'Tracks', 'Links', 'Stalks', 'Symbols'])
      expect([...parts].some((p) => p.endsWith(`#${part}`)), part).toBe(true);
    expect(parts.has('ui/LabelLayer.tsx#LabelDriver')).toBe(true);
    expect(parts.has('ui/LabelLayer.tsx#LabelLayer'), 'the labels’ DOM is outside the canvas').toBe(false);
  });

  test('every three.js tag the app writes is one the canvas registers, or primitive; and the canvas registers none it does not write', () => {
    expect(registered(app).problems).toEqual([]);
    expect(catalogue(app)).toEqual({ unregistered: [], unused: [] });
  });

  test("no road back to r3f's own Canvas, which registers all of three: the scene renders SkeinCanvas, and extend is SkeinCanvas.tsx's alone", () => {
    expect(fiberRoads(app)).toEqual([]);
  });

  test('no context is read in the canvas’s tree: r3f’s bridge, which carried context into its root, is gone (Task 7a review M-4)', () => {
    expect(contextReads(app)).toEqual([]);
  });
});
