import { spawnSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
if (status.status !== 0 || status.stdout.trim()) throw new Error('Commit the working tree before creating a source release.');
await mkdir('artifacts/releases', { recursive: true });
const base = `artifacts/releases/kafka-flight-lab-v${version}`;
for (const args of [
  ['archive', '--format=zip', '--prefix=kafka-flight-lab/', `--output=${base}-repository.zip`, 'HEAD'],
  ['bundle', 'create', `${base}.bundle`, '--all'],
]) {
  const result = spawnSync('git', args, { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log(`Created ${base}-repository.zip and ${base}.bundle`);
