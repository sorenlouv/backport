// Write the package version to a module, so it is known without reading package.json at runtime.
//
// Why: when backport is bundled (e.g. with ncc by backport-github-action) its package.json is not
// shipped with the code, so looking it up at runtime found no version and reported "unknown".
//
// When: invoked by the npm "codegen" script, which `npm run build` runs. The release workflow bumps
// the version in package.json before it builds, so the published version is the one written here.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version)) {
  throw new Error(`Invalid version in package.json: ${version}`);
}

const dir = 'src/generated';
mkdirSync(dir, { recursive: true });
writeFileSync(
  `${dir}/package-version.ts`,
  `/* @generated — DO NOT EDIT MANUALLY. Regenerate with: npm run codegen */\nexport const PACKAGE_VERSION = '${version}';\n`,
);
