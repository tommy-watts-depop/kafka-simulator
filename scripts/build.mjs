import { spawnSync } from 'node:child_process';
import { cp, mkdir, rm } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
const result = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc'], { stdio: 'inherit' });
if (result.status !== 0) process.exit(result.status || 1);
await mkdir('dist', { recursive: true });
for (const file of ['index.html', 'styles.css', 'favicon.svg']) await cp(`apps/web/${file}`, `dist/${file}`);
// Documentation is intentionally not copied into the publicly served web root.
console.log('Built static app and typed packages in dist/.');
