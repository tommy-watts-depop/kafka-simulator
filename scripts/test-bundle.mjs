/** Optional browser-test transport for environments that prohibit all URL navigation.
 * Reuses the real source and real Web Worker; ONLY asset loading is replaced.
 * This is never part of the production build. IndexedDB reload tests need HTTP.
 */
import ts from 'typescript';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
const modules = {};
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) await scan(path);
    else if (entry.name.endsWith('.ts')) {
      let source = await readFile(path, 'utf8');
      if (path === 'apps/web/src/main.ts') source = source.replace("new URL('./simulation.worker.js', import.meta.url)", 'globalThis.__KAFKA_TEST_WORKER_URL__').replace("{ type: 'module', name: 'kafka-simulation' }", "{ type: 'classic', name: 'kafka-simulation-test' }");
      modules[path.replace(/\.ts$/, '.js')] = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    }
  }
}
await scan('packages'); await scan('apps/web/src');
const loader = `(() => { const factories = {${Object.entries(modules).map(([id, source]) => `${JSON.stringify(id)}:function(require,module,exports){\n${source}\n}`).join(',')}}; const cache = {}; function normalize(id){const parts=[];for(const p of id.split('/')){if(p==='..')parts.pop();else if(p!=='.')parts.push(p);}return parts.join('/');} function load(id){id=normalize(id);if(cache[id])return cache[id].exports;const module={exports:{}};cache[id]=module;factories[id](child=>load(normalize(id.slice(0,id.lastIndexOf('/')+1)+child)),module,module.exports);return module.exports;} return load; })()`;
await mkdir('artifacts/browser-transport', { recursive: true });
await writeFile('artifacts/browser-transport/main.js', `${loader}('apps/web/src/main.js');\n`);
await writeFile('artifacts/browser-transport/worker.js', `${loader}('apps/web/src/simulation.worker.js');\n`);
console.log('Built in-memory browser-test transport (not a shipping artifact).');
