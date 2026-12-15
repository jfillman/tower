// Runs `backstage-cli package build` for a package whose package.json points main/module at the committed dist/.
// @backstage/cli-module-build 0.2.0 (Backstage 1.58) reads the build entry from main/module; the 0.1.x line always
// built src/index.ts. This package is installed from a git tag, so main/module must stay on dist/index.esm.js in the
// committed package.json. The wrapper points them at the source for the length of the build and always restores the
// file, so the committed package.json never changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = new URL('../package.json', import.meta.url);
const original = readFileSync(file, 'utf8');
const pkg = JSON.parse(original);
pkg.main = 'src/index.ts';
pkg.module = 'src/index.ts';

let status = 1;
try {
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  status =
    spawnSync('yarn', ['backstage-cli', 'package', 'build'], { stdio: 'inherit' })
      .status ?? 1;
} finally {
  writeFileSync(file, original);
}
process.exit(status);
