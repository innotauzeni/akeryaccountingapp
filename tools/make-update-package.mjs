// Makes a small update package for a Windows Server that already runs Akery: the new application and web pages and the installer, and nothing secret.
// The installer keeps the settings and passwords already on the server. For a first install use tools/make-deployment-package.mjs instead.
//
//   (build first: backend  ./mvnw -DskipTests clean package   and   frontend  npm run build)
//   node tools/make-update-package.mjs --domain akeryaccounting.daraerp.co.zw --out C:\Users\Me\Desktop\Akery-Update.zip
import { existsSync, mkdirSync, copyFileSync, cpSync, rmSync, writeFileSync, statSync, mkdtempSync } from 'node:fs';
import { join, resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const arg = name => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const domain = (arg('domain') ?? '').trim().toLowerCase();
const out = arg('out') ? resolve(arg('out')) : '';
if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain) || !out) { console.error('Usage: node tools/make-update-package.mjs --domain accounts.example.co.zw --out <file.zip>'); process.exit(1); }
if (!relative(root, out).startsWith('..')) { console.error('Write the package outside the repository folder.'); process.exit(1); }

const jar = join(root, 'backend/target/accounting-0.0.1-SNAPSHOT.jar'), site = join(root, 'frontend/dist/frontend/browser');
for (const [what, p] of [['the application', jar], ['the web pages', join(site, 'index.html')], ['the installer', join(root, 'deploy/windows-server/install-server.ps1')], ['the IIS template', join(root, 'deploy/windows-server/web.config.template')]]) {
  if (!existsSync(p)) { console.error(`Missing ${what}: ${p}. Build first.`); process.exit(1); }
}
const stage = mkdtempSync(join(tmpdir(), 'akery-update-'));
try {
  mkdirSync(join(stage, 'app')); mkdirSync(join(stage, 'iis'));
  copyFileSync(jar, join(stage, 'app/accounting.jar'));
  cpSync(site, join(stage, 'site'), { recursive: true });
  copyFileSync(join(root, 'deploy/windows-server/install-server.ps1'), join(stage, 'install-server.ps1'));
  copyFileSync(join(root, 'deploy/windows-server/web.config.template'), join(stage, 'iis/web.config.template'));
  writeFileSync(join(stage, 'domain.txt'), domain + '\r\n');
  writeFileSync(join(stage, 'README-UPDATE.txt'), `AKERY ACCOUNTING: UPDATE FOR ${domain}
==========================================================

This is an update for a server where Akery is already installed. It contains the new application and web pages and nothing secret: your
settings, passwords and database stay as they are.

1. BACK UP THE DATABASE FIRST (this cannot be skipped: the new version changes the database when it starts).
   Sign in as the platform owner, open Platform Control and press "Back up now". Copy the backup somewhere safe.

2. Copy this zip to the server and unzip it to a NEW folder, for example C:\\AkeryUpdate. Do not unzip it over the old installation folder.

3. Open PowerShell with "Run as administrator", go to that folder, and run:

       cd C:\\AkeryUpdate
       Get-ChildItem -Recurse | Unblock-File
       Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
       .\\install-server.ps1 -Check
       .\\install-server.ps1 -RequireHttps

   Use -RequireHttps if the site already answers on https (it does if you added a certificate). If the site is still http only, run
   .\\install-server.ps1 without it. Leaving it out on an https site would remove the redirect to https.

4. Wait one to three minutes: the application builds its new tables when it starts, and visitors may see a 502 until it finishes.
   Then open https://${domain}, press Ctrl+F5 to load the new pages, sign in, and open CRM > Overview.

5. If something is wrong: restore the backup (guide, section 9) and run the installer from the earlier package.

6. When it works, delete the C:\\AkeryUpdate folder.

What is new is described in docs\\USER_GUIDE.md section 45 (the CRM). The morning email, the discount limit, lead forms and the address for
email replies are all off until someone sets them up under CRM > Teams and Targets.
`);
  if (existsSync(out)) rmSync(out);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${stage}\\*' -DestinationPath '${out}' -CompressionLevel Optimal`], { stdio: 'inherit' });
  console.log(`\nWrote ${out} (${(statSync(out).size / 1048576).toFixed(0)} MB) for ${domain}. It holds no passwords or keys.`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
