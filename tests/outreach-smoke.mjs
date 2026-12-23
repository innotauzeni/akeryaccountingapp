// The system owner's selling: prospects imported from rows read from Excel or CSV, a marketing campaign sent a few at a time through the default e-mail provider (a stand-in
// mail server here), demos booked from the e-mail, and unsubscribing for good. node tests/outreach-smoke.mjs
// Start the backend with APP_PUBLIC_URL=http://localhost:4200 APP_OUTREACH_ANY_TIME=true APP_OUTREACH_INTERVAL_MS=1000 (the development script does).
import { createServer as createSocket } from 'node:net';
import { readFileSync } from 'node:fs';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`${key}:\\s*["']?([^"'\\r\\n]+)`))[1];
let failures = 0;
const mails = [];
const smtp = createSocket(socket => {
  let data = false, buffer = '', current = '';
  socket.write('220 test\r\n');
  socket.on('data', chunk => {
    buffer += chunk.toString();
    let at;
    while ((at = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      if (data) {
        if (line === '.') { data = false; mails.push(current); current = ''; socket.write('250 ok\r\n'); } else current += line + '\n';
      } else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
});
await new Promise(r => smtp.listen(8096, r));
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(JSON.stringify(detail)).slice(0, 500)}`); }
async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* plain */ }
  return { status: res.status, body: parsed };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const decode = m => m.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const owner = (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken;
const A = '/api/platform/outreach';
/** Every address is made different on each run, so a second run is not met by the first. */
const tag = s => s.replace(/@([A-Za-z]+)\./g, (_, d) => `@${d}${run}.`);
let providerId;

try {
  // ---- who may
  const email = `outreach-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Org ${run}`, companyName: 'Some Co', baseCurrency: 'USD', fullName: 'Someone', email, password });
  const ordinary = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  check('an ordinary company user cannot see the prospects', (await call('GET', `${A}/lists`, null, ordinary)).status === 403);

  // ---- the sender: info@daraerp.co.zw through the platform's default provider
  const before = (await call('GET', `${A}/settings`, null, owner)).body;
  await call('POST', '/api/platform/email', { name: `Info ${run}`, providerType: 'SMTP', fromAddress: 'info@daraerp.co.zw', fromName: 'DaraERP', values: { host: 'localhost', port: '8096', security: 'NONE', username: 'u', password: '' }, defaultSender: true, active: true }, owner);
  providerId = (await call('GET', '/api/platform/email', null, owner)).body.providers.find(p => p.name === `Info ${run}`).id;
  check('the default sender is info@daraerp.co.zw', (await call('GET', `${A}/settings`, null, owner)).body.sender === 'info@daraerp.co.zw');

  // ---- import: rows as they come from a Google Maps scrape
  const rows = [
    { name: 'Gateway Construction', category: 'Construction company', city: 'Harare', phone: '+263 8677 007124', website: 'http://gateway.co.zw', email: 'qs@gateway.co.zw' },
    { name: 'Barmlo Construction', category: 'Construction company', city: 'Harare', email: 'sales@barmlo.co.zw,infor@barmlo.co.zw,info@barmlo.co.zw,Info@Woodworkshop.Com' },
    { name: 'Same Company Again', category: 'Construction company', city: 'Harare', email: 'QS@Gateway.co.zw' },
    { name: 'No Address Ltd', category: 'Courier', city: 'Harare', email: '' },
    { name: 'Image Only', category: 'Courier', city: 'Harare', email: 'logo@2x.png' },
    { name: 'Sentry Junk', category: 'Courier', city: 'Harare', email: 'abc123@sentry.wixpress.com' },
    { name: 'Chikanga School', category: 'School', city: 'Mutare', email: 'bursar@chikanga.ac.zw' },
    { name: 'Unsub Before', category: 'School', city: 'Mutare', email: 'gone@before.co.zw' },
    { name: 'Sunrise Restaurant', category: 'Restaurant', city: 'Bulawayo', email: 'hello@sunrise.co.zw' },
    { name: '', category: 'x', email: 'noname@x.co.zw' },
  ];
  rows.forEach(r => { r.email = tag(r.email); });
  const name = `Test list ${run}`;
  const first = await call('POST', `${A}/import`, { listName: name, rows }, owner);
  check('rows are imported once each, by address', first.status === 200 && first.body.added === 5 && first.body.duplicates === 1 && first.body.withoutEmail === 3, first.body);
  const prospects = (await call('GET', `${A}/prospects?listId=${first.body.listId}&size=100`, null, owner)).body.items;
  const barmlo = prospects.find(p => p.name === 'Barmlo Construction');
  check('of several addresses in a cell the likeliest person is kept: info@, with the rest remembered', barmlo.email === tag('info@barmlo.co.zw') && barmlo.otherEmails.includes(tag('sales@barmlo.co.zw')) && barmlo.otherEmails.toLowerCase().includes('woodworkshop'), barmlo);
  check('and junk addresses are dropped', !JSON.stringify(prospects).includes('sentry') && !JSON.stringify(prospects).includes('.png'));
  const again = await call('POST', `${A}/import`, { listName: name, rows }, owner);
  check('importing the same sheet again adds nobody', again.body.added === 0 && again.body.duplicates >= 5, again.body);
  const unsubBefore = prospects.find(p => p.name === 'Chikanga School');
  check('the list shows what is in it', (await call('GET', `${A}/lists`, null, owner)).body.find(l => l.id === first.body.listId).prospects === 5);

  // ---- a campaign
  const draft = await call('POST', `${A}/campaigns`, { name: `Launch ${run}`, subject: 'Accounting for {{name}} in {{city}}', body: 'Hello {{name}} team,\n\nWe help {{category}} businesses in {{city}} keep their books.\n\n{{booking_button}}\n\nOr open {{booking_link}} any time.', listId: first.body.listId, fromName: 'DaraERP', replyTo: 'info@daraerp.co.zw' }, owner);
  const cid = draft.body.id;
  check('a campaign is made', draft.status === 200 && cid > 0, draft.body);
  check('it counts who would receive it', (await call('POST', `${A}/audience`, { name: 'x', subject: 'x', body: 'x', listId: first.body.listId, categoryFilter: 'school' }, owner)).body.count === 2);
  const n0 = mails.length;
  const test = await call('POST', `${A}/campaigns/${cid}/test`, { to: 'me@daraerp.co.zw' }, owner);
  await wait(500);
  const sample = decode(mails.at(-1) ?? '');
  check('a test goes to the owner, from info@daraerp.co.zw, with the fields filled and an unsubscribe line', test.status === 200 && mails.length === n0 + 1 && sample.includes('info@daraerp.co.zw') && sample.includes('Accounting for Gateway Construction in Harare')
    && sample.includes('/unsubscribe/') && sample.includes('/book/'), [test.body, sample.slice(0, 600)]);

  // ---- sending, a few at a time, within the daily limit
  const settings = (await call('GET', `${A}/settings`, null, owner)).body;
  const save = patch => call('PUT', `${A}/settings`, { ...settings, ...patch }, owner);
  const today = new Date().toISOString().slice(0, 10);
  const already = (await call('GET', `${A}/campaigns`, null, owner)).body.filter(c => (c.startedAt ?? '').startsWith(today)).reduce((t, c) => t + c.sent, 0);
  check('settings are kept: a daily limit of two more today', (await save({ daily: already + 2, perRun: 5 })).status === 200 && (await call('GET', `${A}/settings`, null, owner)).body.daily === already + 2);
  const started = await call('POST', `${A}/campaigns/${cid}/start`, null, owner);
  check('starting queues everyone who may be written to', started.status === 200 && started.body.queued === 5, started.body);
  check('a started campaign cannot be changed', (await call('PUT', `${A}/campaigns/${cid}`, { name: 'x', subject: 'x', body: 'x' }, owner)).status === 400);
  let view;
  for (let i = 0; i < 30; i++) { await wait(1000); view = (await call('GET', `${A}/campaigns/${cid}`, null, owner)).body; if (view.sent >= 2) break; }
  await wait(3500);
  view = (await call('GET', `${A}/campaigns/${cid}`, null, owner)).body;
  const sentToday = (await call('GET', `${A}/campaigns`, null, owner)).body.reduce((t, c) => t + c.sent, 0);
  check('only as many go as the daily limit allows', view.sent === 2 && view.queued === 3 && view.status === 'SENDING' && sentToday >= 2, view);
  check('a prospect written to is marked contacted', (await call('GET', `${A}/prospects?listId=${first.body.listId}&status=CONTACTED&size=50`, null, owner)).body.total === 2);
  await save({ daily: already + 500, perRun: 5 });
  for (let i = 0; i < 30; i++) { await wait(1000); view = (await call('GET', `${A}/campaigns/${cid}`, null, owner)).body; if (view.status === 'DONE') break; }
  check('raising the limit lets the rest go, and the campaign finishes', view.status === 'DONE' && view.sent === 5 && view.failed === 0, view);

  // ---- a prospect opens the link and books a demo
  const target = prospects.find(p => p.name === 'Sunrise Restaurant');
  const token = (await call('GET', `/api/platform/outreach/prospects?listId=${first.body.listId}&size=100`, null, owner)).body.items.find(p => p.id === target.id) && null;
  void token;
  const mail = decode(mails.find(m => m.includes(tag('hello@sunrise.co.zw'))) ?? '');
  const link = mail.match(/\/book\/([0-9a-f]{32})/);
  check('each e-mail carries that prospect\'s own booking link', !!link, mail.slice(0, 400));
  const info = await call('GET', `/api/public/outreach/info?t=${link[1]}`);
  check('opening the link says who it was for', info.body.name === 'Sunrise Restaurant' && info.body.email === tag('hello@sunrise.co.zw'), info.body);
  const slots = (await call('GET', '/api/public/outreach/slots')).body;
  check('free times are offered on working days only, with notice', slots.length > 5 && slots.every(d => ![0, 6].includes(new Date(d.date + 'T12:00:00').getDay())) && slots[0].times.length > 3, slots.slice(0, 2));
  const at = `${slots[1].date}T${slots[1].times[2]}`;
  const book = body => call('POST', '/api/public/outreach/book', { token: link[1], name: 'Sam Moyo', company: 'Sunrise Restaurant', email: tag('sam@sunrise.co.zw'), phone: '0772000000', startAt: at, note: 'We run three branches', ...body });
  const m0 = mails.length;
  const booked = await book();
  await wait(800);
  check('a demo is booked', booked.status === 200 && booked.body.when.includes('Harare time'), booked.body);
  check('the prospect is sent a confirmation and the owner is told', mails.length >= m0 + 2 && mails.slice(m0).some(m => decode(m).includes(tag('sam@sunrise.co.zw')) && decode(m).includes('Your demo is booked')) && mails.slice(m0).some(m => decode(m).includes('New demo booked')), mails.slice(m0).map(m => decode(m).slice(0, 200)));
  check('the same time cannot be booked twice', (await book({ email: tag('other@x.co.zw'), name: 'Other' })).status === 400);
  check('and is no longer offered', !(await call('GET', '/api/public/outreach/slots')).body.some(d => d.date === slots[1].date && d.times.includes(slots[1].times[2])));
  check('a time that was never offered is refused', (await book({ startAt: `${slots[1].date}T03:00`, email: tag('z@x.co.zw') })).status === 400);
  const demos = (await call('GET', `${A}/demos`, null, owner)).body;
  const mine = demos.find(d => d.email === tag('sam@sunrise.co.zw'));
  check('the owner sees the booking, tied to the prospect', mine && mine.prospectId === target.id && mine.status === 'BOOKED', demos[0]);
  check('and the prospect is marked as having a demo booked', (await call('GET', `${A}/prospects?listId=${first.body.listId}&status=DEMO_BOOKED&size=50`, null, owner)).body.total === 1);
  check('a booking can be cancelled, and the time is free again', (await call('PUT', `${A}/demos/${mine.id}`, { status: 'CANCELLED' }, owner)).status === 200
    && (await call('GET', '/api/public/outreach/slots')).body.some(d => d.date === slots[1].date && d.times.includes(slots[1].times[2])));

  // ---- unsubscribing, for good
  const school = decode(mails.find(m => m.includes(tag('bursar@chikanga.ac.zw'))) ?? '').match(/\/unsubscribe\/([0-9a-f]{32})/);
  const gone = await call('POST', '/api/public/outreach/unsubscribe', { token: school[1] });
  check('a prospect can unsubscribe from the link', gone.status === 200 && gone.body.name === 'Chikanga School', gone.body);
  check('and is marked, and cannot be deleted', (await call('GET', `${A}/prospects?listId=${first.body.listId}&status=UNSUBSCRIBED&size=50`, null, owner)).body.total === 1 && (await call('DELETE', `${A}/prospects/${unsubBefore.id}`, null, owner)).status === 400);
  const reimport = await call('POST', `${A}/import`, { listName: `Later ${run}`, rows: [{ name: 'Chikanga School Again', category: 'School', email: tag('bursar@chikanga.ac.zw') }] }, owner);
  check('importing their address again leaves them out', reimport.body.added === 0 && reimport.body.unsubscribed === 1, reimport.body);
  check('an unknown link does nothing', (await call('POST', '/api/public/outreach/unsubscribe', { token: '0'.repeat(32) })).status === 404);
  const lateMark = prospects.find(p => p.name === 'Unsub Before');
  await call('PUT', `${A}/prospects/${lateMark.id}`, { status: 'UNSUBSCRIBED', note: 'Asked by phone' }, owner);
  const reimport2 = await call('POST', `${A}/import`, { listName: `Later ${run}`, rows: [{ name: 'Unsub Before Again', category: 'School', email: tag('gone@before.co.zw') }] }, owner);
  check('marking someone unsubscribed by hand does the same', reimport2.body.added === 0 && reimport2.body.unsubscribed === 1, reimport2.body);

  // ---- a second campaign reaches nobody already written to
  const second = (await call('POST', `${A}/campaigns`, { name: `Second ${run}`, subject: 's', body: 'b', listId: first.body.listId }, owner)).body.id;
  check('a second campaign to the same list has no one left', (await call('POST', `${A}/campaigns/${second}/start`, null, owner)).status === 400);
  check('an unstarted campaign can be deleted', (await call('DELETE', `${A}/campaigns/${second}`, null, owner)).status === 200);
  await save({ daily: before.daily, perRun: before.perRun });
} finally {
  if (providerId) await call('DELETE', `/api/platform/email/${providerId}`, null, owner);
  smtp.close();
}
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
