import { readdir, readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const excluded = new Set(['.git', 'node_modules', 'dist', 'artifacts', '__pycache__']);
let errors = 0;
async function walk(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (excluded.has(item.name)) continue;
    const path = `${dir}/${item.name}`;
    if (item.isDirectory()) { await walk(path); continue; }
    if (!['.ts', '.mjs', '.py', '.css', '.html', '.json', '.yaml', '.md', '.sh'].includes(extname(path))) continue;
    const text = await readFile(path, 'utf8');
    const problems = [];
    if (/\r/.test(text)) problems.push('Use LF line endings');
    if (!text.endsWith('\n')) problems.push('Missing final newline');
    if (path.startsWith('./packages/simulator/') && /(?:^|[^\w.])(?:Math\.random|Date\.now|document\.|window\.|performance\.now)/m.test(text)) problems.push('Non-deterministic/browser dependency in engine');
    if (problems.length) { console.error(`${path}: ${problems.join('; ')}`); errors++; }
  }
}
await walk('.');
if (errors) process.exit(1);
console.log('Source hygiene and engine-boundary checks passed. TypeScript supplies semantic checks.');
