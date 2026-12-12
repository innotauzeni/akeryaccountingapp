// Rebuilds the catalogue of things a connector can create, from a running development server that has the API description switched on.
//   node tools/build-catalog.mjs [http://localhost:8195]
// Run it after adding or changing a place where records are created, then commit backend/src/main/resources/connector-catalog.json.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildCatalog } from './catalog-lib.mjs';
const base = (process.argv[2] ?? 'http://localhost:8195').replace(/\/$/, '');
const res = await fetch(base + '/v3/api-docs');
if (!res.ok) { console.error(`${base}/v3/api-docs answered ${res.status}. Start the server with API_DOCS=true (the development settings file does).`); process.exit(1); }
const catalog = buildCatalog(await res.json());
writeFileSync(fileURLToPath(new URL('../backend/src/main/resources/connector-catalog.json', import.meta.url)), JSON.stringify(catalog));
console.log(catalog.length, 'places to create records,', catalog.reduce((n, c) => n + c.fields.length, 0), 'fields');
