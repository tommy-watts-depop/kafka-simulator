import { spawn } from 'node:child_process';
import { watch, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const first = spawnSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
if (first.status !== 0) process.exit(first.status || 1);
const compiler = spawn(process.execPath, ['node_modules/typescript/bin/tsc', '--watch', '--preserveWatchOutput'], { stdio: 'inherit' });
const server = spawn(process.execPath, ['scripts/serve.mjs'], { stdio: 'inherit' });
const watcher = watch('apps/web', (_event, name) => {
  if (['index.html', 'styles.css', 'favicon.svg'].includes(String(name))) cpSync(`apps/web/${name}`, `dist/${name}`);
});
console.log('Watching TypeScript and static assets. Refresh the browser after a change.');
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { watcher.close(); compiler.kill(); server.kill(); process.exit(); });
