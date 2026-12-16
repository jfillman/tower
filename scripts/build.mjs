// Runs `backstage-cli package build` for a package whose package.json points main/module at the committed dist/.
// @backstage/cli-module-build 0.2.0 (Backstage 1.58) reads the build entry from main/module; the 0.1.x line always
// built src/index.ts. This package is installed from a git tag, so main/module must stay on dist/index.esm.js in the
// committed package.json. The wrapper points them at the source for the length of the build and always restores the
// file, so the committed package.json never changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

const file = new URL('../package.json', import.meta.url);
const original = readFileSync(file, 'utf8');
const pkg = JSON.parse(original);
pkg.main = 'src/index.ts';
pkg.module = 'src/index.ts';

let child;
let cancelled;
// Ctrl-C or a cancelled CI job: stop the build, then restore the file below instead of dying with it changed.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    cancelled = signal;
    child?.kill(signal);
  });
}

let status = 1;
try {
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  status = await new Promise((resolve, reject) => {
    child = spawn('yarn', ['backstage-cli', 'package', 'build', ...process.argv.slice(2)], { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', code => resolve(code ?? 1));
    if (cancelled) child.kill(cancelled);
  });
} finally {
  writeFileSync(file, original);
}
process.exit(cancelled ? 1 : status);
