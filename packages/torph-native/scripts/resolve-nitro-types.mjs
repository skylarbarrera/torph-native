// Makes the published types self-contained, so an app's TypeScript reads them with React Native's own tsconfig.
//
// The specs re-export nitrogen's runtime modules through the package's `#nitro/*` imports, as Nitrogen requires,
// and nitrogen's declarations for them import the spec's TypeScript source. React Native's tsconfig turns
// `resolvePackageJsonImports` off, and an app type-checks any .ts it reaches in node_modules. So after bob: copy
// nitrogen's declarations into lib/typescript/nitro, pointed at the built spec declarations, and point `#nitro/*`
// in lib/typescript at those copies.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const types = join(root, 'lib/typescript');
const nitrogen = join(root, 'nitrogen/generated/shared/javascript');
const copies = join(types, 'nitro');
const posix = (path) => path.split('\\').join('/');
const relativeTo = (from, to) => {
  const path = posix(relative(from, to));
  return path.startsWith('.') ? path : `./${path}`;
};

mkdirSync(copies, { recursive: true });
for (const name of readdirSync(nitrogen).filter((n) => n.endsWith('.d.cts'))) {
  const text = readFileSync(join(nitrogen, name), 'utf8').replace(/(from\s+)(['"])(\.[^'"]+)\2/g, (whole, from, q, spec) => {
    const target = resolve(nitrogen, spec);
    const source = relative(join(root, 'src'), target);
    if (source.startsWith('..')) return whole;
    return `${from}${q}${relativeTo(copies, join(types, 'src', source))}${q}`;
  });
  if (/from\s+['"](\.\.\/)+src\//.test(text) && !/from\s+['"]\.\.\/src\//.test(text)) {
    throw new Error(`${name}: an import of the spec source was not rewritten`);
  }
  writeFileSync(join(copies, name), text);
}

function* declarations(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* declarations(path);
    else if (name.endsWith('.d.ts')) yield path;
  }
}

for (const file of declarations(types)) {
  const text = readFileSync(file, 'utf8');
  const next = text.replace(/(['"])#nitro\/([^'"]+)\1/g, (_, q, name) => `${q}${relativeTo(dirname(file), join(copies, name))}.cjs${q}`);
  if (next !== text) writeFileSync(file, next);
}
