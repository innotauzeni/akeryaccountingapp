// Turns one of the guides in docs/ into a PDF with the product logo.
// Run from a folder where playwright-core is installed:  node docs/guide-pdf.mjs docs/PRODUCTION_SETUP_MINE.md docs/Akery-Mine-Production-Setup.pdf "Setting up production for a mine"
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const { chromium } = createRequire(process.cwd() + '/')('playwright-core');
const here = fileURLToPath(new URL('.', import.meta.url));
const [source, target, title] = process.argv.slice(2);
if (!source || !target) throw new Error('Usage: guide-pdf.mjs <guide.md> <out.pdf> [title]');
const logo = 'data:image/png;base64,' + readFileSync(here + '../frontend/public/logo-full.png').toString('base64');

const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// **bold**, `code` and [text](link) inside a line
const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

const lines = readFileSync(resolve(source), 'utf8').replace(/\r/g, '').split('\n');
let html = "", list = null, para = [];
const flush = () => { if (para.length) { html += `<p>${inline(para.join(' '))}</p>`; para = []; } };
const close = () => { if (list) { html += `</${list}>`; list = null; } };
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (/^\s*```/.test(line)) {
    flush(); close();
    const code = [];
    while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
    html += `<pre>${esc(code.join('\n'))}</pre>`;
    continue;
  }
  const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
  if (img) { flush(); close(); html += `<figure><img src="data:image/png;base64,${readFileSync(resolve(dirname(resolve(source)), img[2])).toString('base64')}"><figcaption>${inline(img[1])}</figcaption></figure>`; continue; }
  if (/^> /.test(line)) { flush(); close(); html += `<div class="note">${inline(line.slice(2))}</div>`; continue; }
  if (/^# /.test(line)) { flush(); close(); continue; } // the title is in the header
  if (/^### /.test(line)) { flush(); close(); html += `<h3>${inline(line.slice(4))}</h3>`; continue; }
  if (/^## /.test(line)) { flush(); close(); html += `<h2>${inline(line.slice(3))}</h2>`; continue; }
  if (/^\|/.test(line)) {
    flush(); close();
    const rows = [];
    while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
    i--;
    const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const [head, , ...body] = rows;
    html += `<table><thead><tr>${cells(head).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    continue;
  }
  const bullet = line.match(/^(\s*)- (.*)/), number = line.match(/^(\d+)\. (.*)/);
  if (bullet || number) {
    flush();
    const kind = number ? 'ol' : 'ul';
    // a numbered list that resumes after a nested list keeps the number it has in the text
    if (list !== kind) { close(); html += kind === 'ol' ? `<ol start="${number[1]}">` : `<${kind}>`; list = kind; }
    const nested = bullet && bullet[1].length >= 2;
    html += `<li${nested ? ' class="nested"' : ''}>${inline((number ?? bullet)[nested ? 2 : 2])}</li>`;
    continue;
  }
  if (!line.trim()) { flush(); if (list) { /* a list may continue after a blank line */ const next = lines[i + 1] ?? ''; if (!/^\s*(- |\d+\. )/.test(next)) close(); } continue; }
  close();
  para.push(line.trim());
}
flush(); close();

const page = `<!doctype html><meta charset="utf-8"><style>
 body{font:10pt/1.5 Segoe UI,Arial,sans-serif;color:#1e293b;margin:0}
 header{display:flex;justify-content:space-between;align-items:center;border-bottom:4px solid #0b2a66;padding-bottom:8px;margin-bottom:6px}
 header img{height:56px} h1{color:#0b2a66;font-size:19pt;margin:0}
 h2{color:#0b2a66;font-size:12.5pt;margin:16px 0 4px;break-after:avoid}
 h3{color:#334155;font-size:10.5pt;margin:12px 0 3px;break-after:avoid}
 p{margin:5px 0} ul,ol{margin:4px 0 6px;padding-left:20px} li{margin:2px 0} li.nested{margin-left:18px;list-style:circle}
 table{border-collapse:collapse;width:100%;margin:6px 0 8px;break-inside:avoid} th{background:#0b2a66;color:#fff;text-align:left}
 th,td{border:1px solid #cbd5e1;padding:4px 8px;vertical-align:top} tr{break-inside:avoid}
 figure{margin:8px 0 10px;break-inside:avoid} figure img{width:100%;border:1px solid #cbd5e1;border-radius:4px} figcaption{font-size:8.5pt;color:#64748b;margin-top:2px}
 .note{background:#fff7e0;border-left:4px solid #e8a91a;padding:6px 10px;margin:8px 0;break-inside:avoid}
 code{background:#eef2f7;padding:0 4px;border-radius:3px;font-size:9pt}
 pre{background:#0f172a;color:#e2e8f0;padding:8px 12px;border-radius:6px;font:8.6pt/1.45 Consolas,'Courier New',monospace;white-space:pre-wrap;word-break:break-all;margin:6px 0 10px;break-inside:avoid}
</style><header><div><h1>${esc(title ?? 'Akery Accounting')}</h1><p>Akery Accounting</p></div><img src="${logo}"></header>${html}`;

const browser = await chromium.launch({ channel: 'msedge' });
const tab = await browser.newPage();
await tab.setContent(page, { waitUntil: 'load' });
await tab.pdf({
  path: resolve(target), format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:8px;width:100%;text-align:right;padding-right:14mm;color:#64748b">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
  margin: { top: '12mm', bottom: '14mm', left: '14mm', right: '14mm' },
});
await browser.close();
