// The machinery for the captioned demonstration videos: a browser that is recorded, captions and title cards drawn over the page, a cursor that shows where
// the mouse is, helpers that move to a thing and click it like a person would, and the subtitle and narration files written at the end.
// Used by record-demo-video.mjs and record-loan-video.mjs. Run from a folder where playwright-core is installed.
import { createRequire } from 'node:module';
import { writeFileSync, readFileSync, mkdirSync, renameSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

/** --voice: the captions are also spoken (with the Windows voice) and the video is written with sound as an .mp4. */
const VOICE = process.argv.includes('--voice');
/** --fast: a rehearsal that does not wait for the captions to be read. */
const FAST = process.argv.includes('--fast');
export const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };

export async function startKit({ app, out }) {
  const { chromium } = createRequire(process.cwd() + '/')('playwright-core');
  const OUT = resolve(out);
  mkdirSync(dirname(OUT), { recursive: true });
  const work = OUT + '-recording';
  rmSync(work, { recursive: true, force: true });
  const browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 }, recordVideo: { dir: work, size: { width: 1440, height: 810 } } });

  await ctx.addInitScript(() => {
    const css = `
      #__cap{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);max-width:1000px;padding:14px 26px;border-radius:14px;background:rgba(10,25,60,.93);color:#fff;font:600 22px/1.35 Inter,Segoe UI,Arial,sans-serif;
        text-align:center;z-index:2147483646;pointer-events:none;opacity:0;transition:opacity .35s;box-shadow:0 8px 30px rgba(0,0,0,.35)}
      #__cap.on{opacity:1}
      #__card{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:linear-gradient(135deg,#0b1f4d,#12367f);color:#fff;
        font-family:Inter,Segoe UI,Arial,sans-serif;text-align:center;z-index:2147483647;opacity:0;pointer-events:none;transition:opacity .5s}
      #__card.on{opacity:1}
      #__card h1{font-size:60px;margin:0;font-weight:800;letter-spacing:.5px} #__card h1 span{color:#e8a317}
      #__card p{font-size:27px;margin:0;max-width:900px;opacity:.92;line-height:1.4}
      #__card ul{list-style:none;padding:0;margin:8px 0 0;display:flex;flex-wrap:wrap;gap:12px;justify-content:center;max-width:900px}
      #__card li{background:rgba(255,255,255,.12);padding:8px 18px;border-radius:999px;font-size:21px}
      #__cur{position:fixed;width:26px;height:26px;border:3px solid #e8a317;background:rgba(232,163,23,.28);border-radius:50%;z-index:2147483645;pointer-events:none;left:-80px;top:-80px;
        transform:translate(-50%,-50%);transition:transform .12s,background .12s}
      #__cur.d{transform:translate(-50%,-50%) scale(.65);background:rgba(232,163,23,.8)}`;
    const ensure = () => {
      const root = document.documentElement;
      if (!root || document.getElementById('__cap')) return;
      const style = document.createElement('style'); style.textContent = css; root.appendChild(style);
      for (const id of ['__cap', '__card', '__cur']) { const d = document.createElement('div'); d.id = id; root.appendChild(d); }
    };
    ensure();
    document.addEventListener('DOMContentLoaded', ensure);
    addEventListener('mousemove', e => { ensure(); const c = document.getElementById('__cur'); if (c) { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; } }, true);
    addEventListener('mousedown', () => document.getElementById('__cur')?.classList.add('d'), true);
    addEventListener('mouseup', () => document.getElementById('__cur')?.classList.remove('d'), true);
    window.__cap = text => { ensure(); const c = document.getElementById('__cap'); c.textContent = text || ''; c.classList.toggle('on', !!text); };
    window.__card = html => { ensure(); const c = document.getElementById('__card'); c.innerHTML = html || ''; c.classList.toggle('on', !!html); };
  });

  const page = await ctx.newPage();
  /** What to type into the next question box the page asks (prompt); confirmations are simply accepted. */
  const dialogAnswer = { text: undefined };
  page.on('dialog', d => d.accept(dialogAnswer.text));
  const t0 = Date.now();
  const wait = ms => page.waitForTimeout(ms);
  const captions = [];
  const stamp = ms => { const d = new Date(ms); const p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())},${p(d.getUTCMilliseconds(), 3)}`; };

  /** Shows a caption for as long as it takes to read it (or longer if asked); the next caption replaces it. */
  async function say(text, minMs = 0) {
    const ms = Math.max(minMs, 2600, text.split(/\s+/).length * (VOICE ? 460 : 330));
    const from = Date.now() - t0;
    captions.push({ from, to: from + ms, text });
    await page.evaluate(t => window.__cap(t), text);
    await wait(FAST ? 200 : ms);
  }
  const quiet = () => page.evaluate(() => window.__cap(''));
  async function card(html, ms) { await page.evaluate(h => window.__card(h), html); await wait(ms); await page.evaluate(() => window.__card('')); await wait(600); }

  /** The mouse travels to the thing, so the viewer sees where to look. */
  async function point(target) {
    const loc = typeof target === 'string' ? page.locator(target).first() : target;
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 28 });
    await wait(250);
    return loc;
  }
  async function click(target) { const loc = await point(target); await loc.click(); await wait(500); return loc; }
  async function type(target, text, delay = 40) { const loc = await click(target); await loc.fill(''); await page.keyboard.type(text, { delay }); await wait(250); }
  /** A date box is filled in one go (typing into a date box one key at a time is awkward to watch). */
  async function date(target, iso) { const loc = await point(target); await loc.fill(iso); await wait(400); }
  async function pick(selector, choice) {
    const loc = await point(selector);
    if (typeof choice === 'number') await loc.selectOption({ index: choice });
    else if (choice instanceof RegExp) await loc.selectOption({ label: (await loc.locator('option').allInnerTexts()).find(t => choice.test(t)) });
    else await loc.selectOption({ label: choice });
    await wait(600);
  }
  async function menu(group, item) {
    const link = page.locator(`a.nav-main:has(span:text-is("${item}"))`).first();
    await link.waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    if (!(await link.isVisible().catch(() => false))) await click(`button.nav-main:has-text("${group}")`);
    await click(`a.nav-main:has(span:text-is("${item}"))`);
    await wait(1700);
    // a new page starts at the top, whatever the last one was scrolled to
    await page.evaluate(() => { scrollTo(0, 0); document.querySelectorAll('*').forEach(e => { if (e.scrollTop > 0 && !e.closest('aside, nav')) e.scrollTop = 0; }); });
    await wait(500);
  }
  /** Scrolls the page itself, not the menu beside it: the mouse has to be over the page. */
  async function scroll(dy) {
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.mouse.move(820, 420, { steps: 12 });
    for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, dy / 8); await wait(110); }
    await wait(500);
  }
  async function signIn({ email, password }) {
    await page.goto(app + '/login'); await wait(1500);
    await type('input[name=email]', email); await type('#password', password, 60);
    await click('button:has-text("Sign in")'); await page.waitForURL(/dashboard|\/$/, { timeout: 30000 }).catch(() => {}); await wait(2500);
  }
  async function signOut() { await click('button[aria-label="Sign out"]'); await wait(2500); }
  /** Chooses a branch in the company and branch box at the top. */
  async function chooseBranch(label) {
    await click('button[aria-label="Company and branch"]');
    await pick('select >> nth=1', label);
    await page.keyboard.press('Escape'); await wait(500);
  }

  /** Ends the recording and writes the video, the subtitles and the narration. */
  async function finish() {
    const video = page.video();
    await page.close();
    await ctx.close();
    const raw = await video.path();
    await browser.close();
    const target = OUT + '.webm';
    rmSync(target, { force: true });
    renameSync(raw, target);
    rmSync(work, { recursive: true, force: true });
    writeFileSync(OUT + '.srt', captions.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join('\n'));
    writeFileSync(OUT + '-narration.txt', 'Narration for the video, in order. Read each line at a natural pace while its caption is on screen.\n\n' + captions.map((c, i) => `${i + 1}. ${c.text}`).join('\n\n') + '\n');
    if (VOICE) await addVoice(OUT, captions, target);
    console.log(`Wrote ${target}, ${OUT}.srt and ${OUT}-narration.txt (${Math.round((Date.now() - t0) / 1000)} seconds)`);
  }

  return { page, wait, say, quiet, card, point, click, type, date, pick, menu, scroll, signIn, signOut, chooseBranch, finish, app, dialogAnswer };
}

/** Speaks every caption at the moment it appears, and joins the sound to the video. Needs ffmpeg with H.264 and AAC (set FFMPEG, or one is looked for in the editor extensions). */
async function addVoice(OUT, captions, webm) {
  const folder = OUT + '-voice';
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'captions.json'), JSON.stringify(captions.map(c => ({ text: c.text }))));
  const script = new URL('./voice.ps1', import.meta.url);
  const run = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(script), join(folder, 'captions.json'), folder, arg('voice', 'Microsoft Zira Desktop')], { encoding: 'utf8' });
  if (run.status !== 0) { console.log('The voice could not be made:', run.stderr); return; }
  const RATE = 22050;
  const total = Math.ceil((captions.at(-1).to / 1000 + 3) * RATE);
  const mix = Buffer.alloc(total * 2);
  captions.forEach((c, i) => {
    const wav = readFileSync(join(folder, String(i + 1).padStart(4, '0') + '.wav'));
    let at = 12;
    while (at < wav.length - 8 && wav.toString('ascii', at, at + 4) !== 'data') at += 8 + wav.readUInt32LE(at + 4);
    const pcm = wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4));
    const start = Math.floor((c.from / 1000 + 0.25) * RATE) * 2;
    for (let k = 0; k + 1 < pcm.length && start + k + 1 < mix.length; k += 2) mix.writeInt16LE(Math.max(-32768, Math.min(32767, mix.readInt16LE(start + k) + pcm.readInt16LE(k))), start + k);
  });
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + mix.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(mix.length, 40);
  const track = join(folder, 'voice.wav');
  writeFileSync(track, Buffer.concat([head, mix]));
  const ffmpeg = process.env.FFMPEG || findFfmpeg();
  if (!ffmpeg) { console.log('No ffmpeg with H.264 and AAC was found: the voice is in ' + track + ' (set FFMPEG to join it to the video)'); return; }
  const out = OUT + '.mp4';
  const done = spawnSync(ffmpeg, ['-y', '-i', webm, '-i', track, '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-shortest', out], { encoding: 'utf8' });
  if (done.status !== 0) { console.log('ffmpeg failed:', (done.stderr || '').slice(-400)); return; }
  console.log('Wrote ' + out + ' (with the voice)');
}

function findFfmpeg() {
  const root = join(process.env.USERPROFILE ?? '', '.vscode', 'extensions');
  if (!existsSync(root)) return null;
  for (const d of readdirSync(root)) { const f = join(root, d, 'bin', 'ffmpeg.exe'); if (existsSync(f)) return f; }
  return null;
}
