import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

export function compareSpecs(local, live) {
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
  const operations = spec => new Map(Object.entries(spec.paths ?? {}).flatMap(([path, item]) =>
    methods.filter(method => item[method]).map(method => [method + ' ' + path, item[method]])));
  const a = operations(local), b = operations(live);
  const same = (x, y) => JSON.stringify(canonical(x)) === JSON.stringify(canonical(y));
  const missing = [...b.keys()].filter(key => !a.has(key));
  const extra = [...a.keys()].filter(key => !b.has(key));
  const changed = [...b.keys()].filter(key => a.has(key) && !same(a.get(key), b.get(key)));
  const sections = ['openapi', 'info', 'servers', 'components', 'security']
    .filter(key => !same(local[key], live[key]));
  return { missing, extra, changed, sections };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const response = await fetch('https://api.veiled.lol/api/v10/openapi.json', { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('Live OpenAPI HTTP ' + response.status);
  const local = JSON.parse(await fs.readFile(new URL('../spec/bot-v10.openapi.json', import.meta.url), 'utf8'));
  const diff = compareSpecs(local, await response.json());
  console.log(JSON.stringify(diff, null, 2));
  if (Object.values(diff).some(items => items.length)) process.exitCode = 1;
}
