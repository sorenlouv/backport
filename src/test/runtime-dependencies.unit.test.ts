import { readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_DIR = join(ROOT_DIR, 'src');

// The same files as the published build (see `tsconfig.build.json`)
function isPublishedSourceFile(relativePath: string) {
  return (
    relativePath.endsWith('.ts') &&
    !relativePath.endsWith('.d.ts') &&
    !relativePath.endsWith('.test.ts') &&
    !relativePath.startsWith('test/')
  );
}

// `from 'x'`, `import 'x'` and `import('x')`, including type-only imports: they end up in the published `.d.ts` files
const IMPORT_SPECIFIER_PATTERN =
  /(?:\bfrom\s+|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g;

function getPackageName(specifier: string) {
  const [first, second] = specifier.split('/');
  return specifier.startsWith('@') ? `${first}/${second}` : first;
}

describe('runtime dependencies', () => {
  it('declares every package imported by the published sources in `dependencies`', () => {
    const { dependencies } = JSON.parse(
      readFileSync(join(ROOT_DIR, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };

    const sourceFiles = readdirSync(SRC_DIR, { recursive: true })
      .map((entry) => entry.toString())
      .filter(isPublishedSourceFile);

    // sanity check: the recursive scan must actually find the sources
    expect(sourceFiles).toContain('entrypoint.api.ts');

    const undeclaredImports = sourceFiles.flatMap((relativePath) => {
      const code = readFileSync(join(SRC_DIR, relativePath), 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)) // usage examples in comments
        .join('\n');
      return [...code.matchAll(IMPORT_SPECIFIER_PATTERN)]
        .map(([, specifier]) => specifier)
        .filter(
          (specifier) =>
            !specifier.startsWith('.') &&
            !specifier.startsWith('node:') &&
            !builtinModules.includes(specifier),
        )
        .filter((specifier) => !(getPackageName(specifier) in dependencies))
        .map((specifier) => `src/${relativePath}: ${specifier}`);
    });

    // A package that is only installed as a dependency of a dependency can disappear or change major version in any release of that package
    expect(undeclaredImports).toEqual([]);
  });
});
