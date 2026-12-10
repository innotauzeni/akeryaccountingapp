// Builds the Akery Accounting user manual: docs/manual/*.md  ->  docs/Akery-Accounting-Manual.pdf
// Run from a folder where playwright-core and pdf-lib are installed:  node C:/path/to/docs/manual-pdf.mjs
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(process.cwd() + '/');
const { chromium } = require('playwright-core');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const here = fileURLToPath(new URL('.', import.meta.url));
const dir = resolve(here, 'manual');
const logo = 'data:image/png;base64,' + readFileSync(resolve(here, '../frontend/public/logo-full.png')).toString('base64');
const version = process.argv[2] ?? new Date().toISOString().slice(0, 10);

const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const images = new Map();
const img = path => {
  if (!images.has(path)) { try { images.set(path, 'data:image/png;base64,' + readFileSync(resolve(dir, path)).toString('base64')); } catch { images.set(path, null); } }
  return images.get(path);
};

const CSS = `
 @page { size: A4; margin: 16mm 16mm 20mm 16mm }
 body{font:10pt/1.55 Segoe UI,Arial,sans-serif;color:#1e293b;margin:0;padding:0}
 .page{padding:0}
 h1.chapter{color:#0b2a66;font-size:24pt;margin:0 0 4mm;padding-bottom:3mm;border-bottom:4px solid #e8a91a}
 .chapter-no{color:#e8a91a;font-weight:700;letter-spacing:.15em;text-transform:uppercase;font-size:10pt;margin-bottom:2mm}
 h2{color:#0b2a66;font-size:15pt;margin:7mm 0 2mm;break-after:avoid}
 h3{color:#1d4ed8;font-size:11.5pt;margin:5mm 0 1.5mm;break-after:avoid}
 p{margin:2mm 0;text-align:left} ul,ol{margin:2mm 0 3mm;padding-left:6mm} li{margin:1mm 0} li.nested{margin-left:6mm;list-style:circle}
 table{border-collapse:collapse;width:100%;margin:3mm 0 4mm;font-size:9pt} th{background:#0b2a66;color:#fff;text-align:left}
 th,td{border:1px solid #cbd5e1;padding:1.2mm 2.2mm;vertical-align:top} tr{break-inside:avoid} tbody tr:nth-child(even){background:#f8fafc}
 code{background:#eef2f7;padding:0 1mm;border-radius:1mm;font-size:8.8pt}
 pre{background:#0f172a;color:#e2e8f0;padding:3mm;border-radius:2mm;font-size:8.3pt;line-height:1.4;white-space:pre-wrap;break-inside:avoid}
 figure{margin:4mm 0;break-inside:avoid;text-align:center} figure img{max-width:100%;max-height:112mm;object-fit:contain;border:1px solid #cbd5e1;border-radius:1.5mm;box-shadow:0 1px 4px rgba(15,23,42,.15)}
 figcaption{font-size:8.5pt;color:#64748b;margin-top:1.2mm;font-style:italic}
 .box{padding:2.5mm 3.5mm;margin:3mm 0;border-left:1.4mm solid;border-radius:0 1.5mm 1.5mm 0;break-inside:avoid;font-size:9.6pt}
 .box b.label{display:block;font-size:8pt;letter-spacing:.12em;text-transform:uppercase;margin-bottom:.6mm}
 .why{background:#eef2ff;border-color:#4f46e5} .why b.label{color:#4338ca}
 .tip{background:#ecfdf5;border-color:#10b981} .tip b.label{color:#047857}
 .warn{background:#fef2f2;border-color:#ef4444} .warn b.label{color:#b91c1c}
 .note{background:#fff7e0;border-color:#e8a91a} .note b.label{color:#92400e}
 .flow{display:flex;flex-wrap:wrap;align-items:stretch;gap:0;margin:4mm 0;break-inside:avoid}
 .flow .step{background:#0b2a66;color:#fff;padding:2mm 3mm;border-radius:2mm;font-size:8.8pt;font-weight:600;text-align:center;max-width:36mm;display:flex;align-items:center;justify-content:center}
 .flow .arrow{color:#e8a91a;font-size:15pt;font-weight:700;padding:0 1.5mm;display:flex;align-items:center}
 .flow .step.alt{background:#1d4ed8} .flow .step.end{background:#047857}
 .part{height:240mm;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:0 20mm}
 .part .n{color:#e8a91a;font-weight:700;letter-spacing:.2em;text-transform:uppercase}
 .part h1{color:#0b2a66;font-size:34pt;margin:4mm 0 6mm;border-bottom:4px solid #e8a91a;padding-bottom:4mm}
 .part p{font-size:12pt;color:#475569;max-width:140mm}
 .cover{height:245mm;display:flex;flex-direction:column;justify-content:space-between;padding:8mm 6mm 0}
 .cover img.logo{height:44mm;align-self:flex-start}
 .cover h1{font-size:40pt;color:#0b2a66;margin:0;line-height:1.1}
 .cover h2{font-size:17pt;color:#475569;font-weight:400;margin:4mm 0 0}
 .cover .bar{height:4mm;background:linear-gradient(90deg,#0b2a66,#e8a91a);margin:10mm 0}
 .cover .meta{color:#64748b;font-size:10pt}
 .toc h1{color:#0b2a66;font-size:24pt;border-bottom:4px solid #e8a91a;padding-bottom:3mm}
 .toc .row{display:flex;gap:2mm;align-items:baseline;margin:1.2mm 0} .toc .row .dots{flex:1;border-bottom:1px dotted #94a3b8}
 .toc .part-row{font-weight:700;color:#0b2a66;margin-top:4mm;font-size:11pt} .toc .ch{font-weight:600}
 .toc .sec{margin-left:7mm;font-size:9pt;color:#475569}
`;

function parse(md, dirName) {
  const lines = md.replace(/\r/g, '').split('\n');
  const meta = { title: '', sections: [], part: null };
  let html = '', list = null, para = [], i = 0;
  const flush = () => { if (para.length) { html += `<p>${inline(para.join(' '))}</p>`; para = []; } };
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if ((m = line.match(/^%\s*part:\s*(.+?)\s*\|\s*(.*)$/))) { meta.part = { title: m[1], text: m[2] }; continue; }
    if (/^---pagebreak---\s*$/.test(line)) { flush(); close(); continue; }
    if (/^```/.test(line)) { flush(); close(); const code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); html += `<pre>${esc(code.join('\n'))}</pre>`; continue; }
    if ((m = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/))) { flush(); close(); const src = img(m[2]); html += src ? `<figure><img src="${src}"><figcaption>${inline(m[1])}</figcaption></figure>` : `<p><i>[missing image ${esc(m[2])}]</i></p>`; continue; }
    if ((m = line.match(/^FLOW:\s*(.+)$/))) { flush(); close(); const steps = m[1].split(/\s*->\s*/); html += '<div class="flow">' + steps.map((s, k) => (k ? '<span class="arrow">&#10140;</span>' : '') + `<span class="step${k === steps.length - 1 ? ' end' : k % 2 ? ' alt' : ''}">${inline(s)}</span>`).join('') + '</div>'; continue; }
    if ((m = line.match(/^>\s*(WHY|TIP|WARNING|NOTE):\s*(.*)$/))) {
      flush(); close();
      const kind = { WHY: ['why', 'Why we do this'], TIP: ['tip', 'Tip'], WARNING: ['warn', 'Be careful'], NOTE: ['note', 'Note'] }[m[1]];
      let text = m[2]; while (i + 1 < lines.length && /^>\s?[^A-Z]|^>\s?$/.test(lines[i + 1]) === false && /^>\s/.test(lines[i + 1]) && !/^>\s*(WHY|TIP|WARNING|NOTE):/.test(lines[i + 1])) text += ' ' + lines[++i].replace(/^>\s?/, '');
      html += `<div class="box ${kind[0]}"><b class="label">${kind[1]}</b>${inline(text)}</div>`; continue;
    }
    if (/^# /.test(line)) { flush(); close(); meta.title = line.slice(2).trim(); continue; }
    if (/^## /.test(line)) { flush(); close(); const t = line.slice(3).trim(); meta.sections.push(t); html += `<h2>${inline(t)}</h2>`; continue; }
    if (/^### /.test(line)) { flush(); close(); html += `<h3>${inline(line.slice(4))}</h3>`; continue; }
    if (/^\|/.test(line)) {
      flush(); close();
      const rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]); i--;
      const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const [head, , ...body] = rows;
      html += `<table><thead><tr>${cells(head).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      continue;
    }
    const bullet = line.match(/^(\s*)- (.*)/), number = line.match(/^(\d+)\. (.*)/);
    if (bullet || number) {
      flush();
      const kind = number ? 'ol' : 'ul';
      if (list !== kind) { close(); html += kind === 'ol' ? `<ol start="${number[1]}">` : '<ul>'; list = kind; }
      const nested = bullet && bullet[1].length >= 2;
      html += `<li${nested ? ' class="nested"' : ''}>${inline((number ?? bullet)[2])}</li>`;
      continue;
    }
    if (!line.trim()) { flush(); if (list) { const next = lines[i + 1] ?? ''; if (!/^\s*(- |\d+\. )/.test(next)) close(); } continue; }
    close(); para.push(line.trim());
  }
  flush(); close();
  return { meta, html };
}

const files = readdirSync(dir).filter(f => /^\d\d-.*\.md$/.test(f)).sort();
const chapters = [];
let number = 0;
for (const f of files) {
  const { meta, html } = parse(readFileSync(resolve(dir, f), 'utf8'), dir);
  const numbered = !/^00-/.test(f) && !/^9\d-/.test(f);
  chapters.push({ file: f, meta, html, no: numbered ? ++number : null });
}

const browser = await chromium.launch({ channel: 'msedge' });
const tab = await browser.newPage();
async function render(body) {
  await tab.setContent(`<!doctype html><meta charset="utf-8"><style>${CSS}</style>${body}`, { waitUntil: 'load' });
  return await tab.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
}
const count = async bytes => (await PDFDocument.load(bytes)).getPageCount();

// 1. each chapter on its own
const rendered = [];
for (const c of chapters) {
  let body = '';
  if (c.meta.part) body += `<div class="part" style="break-after:page"><div class="n">Part</div><h1>${esc(c.meta.part.title)}</h1><p>${esc(c.meta.part.text)}</p></div>`;
  body += `<div class="page">${c.no ? `<div class="chapter-no">Chapter ${c.no}</div>` : ''}<h1 class="chapter">${esc(c.meta.title)}</h1>${c.html}</div>`;
  const bytes = await render(body);
  rendered.push({ ...c, bytes, pages: await count(bytes) });
  console.log(c.file, rendered.at(-1).pages, 'pages');
}

// 2. cover and contents, now that the page numbers are known
const coverBytes = await render(`<div class="page"><div class="cover"><img class="logo" src="${logo}"><div><h1>Akery Accounting</h1><h2>The complete user and set-up manual</h2><div class="bar"></div>
  <div class="meta">Every module, how to set up a company from nothing, and why each step is done.<br>Accounting &middot; Sales &middot; Purchases &middot; Stock &middot; Banking &middot; Payroll &middot; Loans &middot; Production &middot; Rental &middot; Bureau de change &middot; Reports &middot; Security</div></div>
  <div class="meta">Version ${esc(version)}</div></div></div>`);
const tocFor = (start) => {
  let page = start, out = '<div class="page toc"><h1>Contents</h1>';
  for (const c of rendered) {
    if (c.meta.part) { out += `<div class="row part-row"><span>${esc(c.meta.part.title)}</span><span class="dots"></span><span>${page + 1}</span></div>`; page += 1; }
    out += `<div class="row ch"><span>${c.no ? c.no + '.' : ''} ${esc(c.meta.title)}</span><span class="dots"></span><span>${page + 1}</span></div>`;
    for (const s of c.meta.sections.slice(0, 14)) out += `<div class="row sec"><span>${esc(s)}</span></div>`;
    page += c.pages - (c.meta.part ? 1 : 0);
  }
  return out + '</div>';
};
const startPage = (await count(coverBytes));
let tocBytes = await render(tocFor(startPage + 5));
const tocPages = await count(tocBytes);
tocBytes = await render(tocFor(startPage + tocPages));

// 3. put it together and number the pages
const out = await PDFDocument.create();
const font = await out.embedFont(StandardFonts.Helvetica);
for (const bytes of [coverBytes, tocBytes, ...rendered.map(r => r.bytes)]) {
  const doc = await PDFDocument.load(bytes);
  for (const p of await out.copyPages(doc, doc.getPageIndices())) out.addPage(p);
}
const total = out.getPageCount();
out.getPages().forEach((p, k) => {
  if (k === 0) return;
  const { width } = p.getSize();
  p.drawText(`Akery Accounting manual`, { x: 42, y: 22, size: 8, font, color: rgb(0.39, 0.45, 0.55) });
  const label = `Page ${k + 1} of ${total}`;
  p.drawText(label, { x: width - 42 - font.widthOfTextAtSize(label, 8), y: 22, size: 8, font, color: rgb(0.39, 0.45, 0.55) });
});
writeFileSync(resolve(here, 'Akery-Accounting-Manual.pdf'), await out.save());
await browser.close();
console.log('pages in all:', total);
