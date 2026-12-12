// The catalogue of things a connector can create is written from the API's own description. This fails when the API has changed
// and the catalogue has not been rebuilt (node tools/build-catalog.mjs). Needs the development server, which has the API description switched on.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildCatalog } from '../tools/catalog-lib.mjs';
const BASE = process.env.API ?? 'http://localhost:8095';
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const res = await fetch(BASE + '/v3/api-docs');
if (!res.ok) {
  console.log(`SKIP  the API description is off on ${BASE} (${res.status}); start the server with API_DOCS=true`);
} else {
  const fresh = buildCatalog(await res.json());
  const committed = JSON.parse(readFileSync(fileURLToPath(new URL('../backend/src/main/resources/connector-catalog.json', import.meta.url)), 'utf8'));
  const paths = list => list.map(e => e.path);
  check('the catalogue has every place the API creates records', JSON.stringify(paths(fresh)) === JSON.stringify(paths(committed)), { missing: paths(fresh).filter(p => !paths(committed).includes(p)), extra: paths(committed).filter(p => !paths(fresh).includes(p)) });
  const changed = fresh.filter(e => JSON.stringify(e) !== JSON.stringify(committed.find(c => c.path === e.path)));
  check('and every field of each, so it is up to date', changed.length === 0, changed.map(e => e.path));
  console.log(failures ? `\n${failures} FAILED: run node tools/build-catalog.mjs and commit backend/src/main/resources/connector-catalog.json` : '\nALL PASSED');
}
process.exitCode = failures ? 1 : 0;
