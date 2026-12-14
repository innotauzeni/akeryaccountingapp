// Builds the Windows Server deployment package, proves it works on this computer, and zips it.
//
//   OWNER_PASSWORD='...' node tools/make-deployment-package.mjs --owner-email x@y.z --owner-username Inno --out C:\path\Akery-Windows-Server-Package.zip
//
// Options: --owner-email, --owner-username (required), OWNER_PASSWORD in the environment (required: it is never taken from the command line)
//   --domain accounts.example.co.zw             (required) the web address the package is made for; the installer then needs no parameter
//   --render-guide <file>                        only writes the guide for that domain to <file> (to make the PDF from), then stops
//   --db-name akery  --db-user akery            names the database script creates
//   --guide-pdf <file>                           the guide as a PDF to put in docs\ (the Markdown is always included)
//   --prereqs <folder>                           the two Microsoft IIS installers (rewrite_amd64_en-US.msi, requestRouter_amd64.msi)
//   --mysql-bin <folder> --java <java.exe>       used to prove the package (a throwaway database is made and removed)
//   --skip-verify                                 do not start the application to prove the package
// The package holds secrets (fresh random keys and database password, and the owner's login). It is never committed: write it outside the repository.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const has = n => process.argv.includes('--' + n);
const fail = m => { console.error('ERROR: ' + m); process.exit(1); };

const domain = (arg('domain') ?? '').trim().toLowerCase();
if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) { console.error('ERROR: give --domain, such as accounts.example.co.zw (no https://, no slash).'); process.exit(1); }
if (arg('render-guide')) { writeFileSync(arg('render-guide'), readFileSync(join(root, 'docs/WINDOWS_SERVER_DEPLOYMENT.md'), 'utf8').split('{{DOMAIN}}').join(domain)); console.log('Wrote', arg('render-guide')); process.exit(0); }
const ownerEmail = arg('owner-email'), ownerUser = arg('owner-username'), ownerPassword = process.env.OWNER_PASSWORD;
if (!ownerEmail || !ownerUser || !ownerPassword) fail('Give --owner-email and --owner-username, and put the password in the OWNER_PASSWORD environment variable.');
const out = arg('out');
if (!out) fail('Give --out, the zip file to write (outside the repository).');
if (resolve(out).startsWith(root)) fail('The package holds secrets: write it outside the repository.');
const dbName = arg('db-name', 'akery'), dbUser = arg('db-user', 'akery');
const mysqlBin = arg('mysql-bin', 'C:\\laragon\\bin\\mysql\\mysql-8.4.3-winx64\\bin');
const java = arg('java', 'C:\\Program Files\\Java\\jdk-27.0.1.1\\bin\\java.exe');
const prereqs = arg('prereqs', 'C:\\Users\\Admin\\Desktop\\akery-iis-drop\\prereqs');
const jar = join(root, 'backend/target/accounting-0.0.1-SNAPSHOT.jar');
const site = join(root, 'frontend/dist/frontend/browser');
const kit = join(root, 'deploy/windows-server');
for (const [what, p] of [['the built application (run the backend build)', jar], ['the built web pages (run the frontend build)', join(site, 'index.html')], ['the web.config template', join(root, 'deploy/windows-server/web.config.template')]]) {
  if (!existsSync(p)) fail(`Missing ${what}: ${p}`);
}

const secret = n => randomBytes(n).toString('base64url');
const values = { DB_NAME: dbName, DB_USER: dbUser, DB_PASSWORD: secret(24), JWT_SECRET: secret(48), SECRET_KEY: secret(48), OWNER_EMAIL: ownerEmail, OWNER_USERNAME: ownerUser };
/** A value inside double quotes in YAML. */
const yq = v => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const render = (text, v, extra = {}) => Object.entries({ ...v, ...extra }).reduce((t, [k, val]) => t.split(`{{${k}}}`).join(val), text);
const ymlValues = { ...values, OWNER_PASSWORD: yq(ownerPassword), OWNER_EMAIL: yq(ownerEmail), OWNER_USERNAME: yq(ownerUser) };

const stage = mkdtempSync(join(tmpdir(), 'akery-package-'));
const pkg = join(stage, 'Akery-Windows-Server-Package');
for (const d of ['app', 'site', 'config', 'iis', 'sql', 'prereqs', 'docs']) mkdirSync(join(pkg, d), { recursive: true });
cpSync(jar, join(pkg, 'app/accounting.jar'));
cpSync(site, join(pkg, 'site'), { recursive: true });
cpSync(join(kit, 'web.config.template'), join(pkg, 'iis/web.config.template'));
cpSync(join(kit, 'install-server.ps1'), join(pkg, 'install-server.ps1'));
writeFileSync(join(pkg, 'config/application.yml'), render(readFileSync(join(kit, 'application.template.yml'), 'utf8'), ymlValues, { DOMAIN: domain }));
writeFileSync(join(pkg, 'domain.txt'), domain + '\n');
for (const f of ['01-create-database-and-user.sql', '03-verify-installation.sql', '04-maintenance.sql']) writeFileSync(join(pkg, 'sql', f), render(readFileSync(join(kit, 'sql', f), 'utf8'), values));
writeFileSync(join(pkg, 'docs/Akery-Windows-Server-Deployment-Guide.md'), readFileSync(join(root, 'docs/WINDOWS_SERVER_DEPLOYMENT.md'), 'utf8').split('{{DOMAIN}}').join(domain));
if (arg('guide-pdf')) cpSync(arg('guide-pdf'), join(pkg, 'docs/Akery-Windows-Server-Deployment-Guide.pdf'));

// the two IIS modules, which must carry Microsoft's signature
for (const m of ['rewrite_amd64_en-US.msi', 'requestRouter_amd64.msi']) {
  const src = join(prereqs, m);
  if (!existsSync(src)) fail(`Missing ${src}. Download from https://www.iis.net/downloads/microsoft/url-rewrite and /application-request-routing, or give --prereqs.`);
  const status = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-AuthenticodeSignature '${src}').Status`]).toString().trim();
  if (status !== 'Valid') fail(`${m} is not signed by Microsoft (${status})`);
  cpSync(src, join(pkg, 'prereqs', m));
}

// prove it: build a throwaway database from the package's own SQL, start the packaged application on the packaged settings, sign in as the owner
const mysql = (args, input) => execFileSync(join(mysqlBin, 'mysql.exe'), args, { input, encoding: 'utf8' });
if (!has('skip-verify')) {
  const testName = 'akery_pkgtest', testUser = 'akery_pkgtest';
  const tv = { ...values, DB_NAME: testName, DB_USER: testUser };
  const cleanup = () => { try { mysql(['-uroot', '-e', `DROP DATABASE IF EXISTS \`${testName}\`; DROP USER IF EXISTS '${testUser}'@'localhost';`]); } catch { /* nothing to remove */ } };
  cleanup();
  let child;
  try {
    console.log('Proving the package: running its database script on a throwaway database…');
    mysql(['-uroot'], render(readFileSync(join(kit, 'sql/01-create-database-and-user.sql'), 'utf8'), tv));
    const run = join(stage, 'run');
    mkdirSync(join(run, 'config'), { recursive: true });
    writeFileSync(join(run, 'config/application.yml'), render(readFileSync(join(kit, 'application.template.yml'), 'utf8'), { ...tv, OWNER_PASSWORD: yq(ownerPassword), OWNER_EMAIL: yq(ownerEmail), OWNER_USERNAME: yq(ownerUser) }, { DOMAIN: domain }));
    console.log('Starting the packaged application on its packaged settings (port 8197)…');
    const log = [];
    child = spawn(java, ['-jar', join(pkg, 'app/accounting.jar')], { cwd: run, env: { ...process.env, SERVER_PORT: '8197' } });
    child.stdout.on('data', d => log.push(String(d))); child.stderr.on('data', d => log.push(String(d)));
    let up = false;
    for (let i = 0; i < 90 && !up; i++) {
      await new Promise(r => setTimeout(r, 2000));
      try { up = (await fetch('http://localhost:8197/api/public/lookups')).ok; } catch { /* not yet */ }
      if (child.exitCode !== null) fail('The application stopped at start:\n' + log.join('').split('\n').slice(-25).join('\n'));
    }
    if (!up) fail('The application did not start within 3 minutes:\n' + log.join('').split('\n').slice(-25).join('\n'));
    const login = async id => (await fetch('http://localhost:8197/api/public/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: id, password: ownerPassword }) })).status;
    const byName = await login(ownerUser), byMail = await login(ownerEmail);
    console.log(`Owner sign-in: by username ${byName}, by e-mail ${byMail}`);
    if (byName !== 200 || byMail !== 200) fail('The platform owner cannot sign in with the packaged settings.');
    const verify = mysql([`-u${testUser}`, `-p${values.DB_PASSWORD}`, testName, '-t'], render(readFileSync(join(kit, 'sql/03-verify-installation.sql'), 'utf8'), tv));
    console.log(verify.split('\n').slice(0, 14).join('\n'));
    const counts = verify.match(/migrations_applied\s*\|\s*migrations_failed\s*\|[\s\S]*?\n\|\s*(\d+)\s*\|\s*(\d+)\s*\|/);
    if (!counts || Number(counts[1]) < 1 || counts[2] !== '0') fail('A migration failed, or none ran: see the output above.');
    console.log(`Migrations applied: ${counts[1]}, failed: ${counts[2]}`);
    if (!new RegExp(ownerEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(verify)) fail('The owner is not in the database.');
    // the structure the application built, for the reference file
    const dump = execFileSync(join(mysqlBin, 'mysqldump.exe'), ['-uroot', '--no-data', '--skip-dump-date', '--skip-comments', '--set-gtid-purged=OFF', testName], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    writeFileSync(join(pkg, 'sql/02-schema-reference.sql'), `-- Akery Accounting: the structure of the database after the application has built it. FOR REVIEW ONLY: do not run this file.\n-- The application creates all of this itself at its first start (and adds to it at each new version).\n\n` + dump.replace(/ AUTO_INCREMENT=\d+/g, '').replace(/`akery_pkgtest`/g, '`' + dbName + '`'));
    console.log('Proved: the database script, the packaged settings and the owner login all work.');
  } finally {
    if (child && child.exitCode === null) { child.kill(); await new Promise(r => setTimeout(r, 2000)); }
    cleanup();
  }
} else {
  writeFileSync(join(pkg, 'sql/02-schema-reference.sql'), '-- Not generated: the package was built with --skip-verify.\n');
}

writeFileSync(join(pkg, 'README-FIRST.txt'), `AKERY ACCOUNTING: WINDOWS SERVER PACKAGE FOR ${domain}
====================================================${'='.repeat(domain.length)}

1. Read docs\\Akery-Windows-Server-Deployment-Guide.pdf (or the .md). It lists what the server needs and every step.
2. This package holds PASSWORDS (config\\application.yml, sql\\01-create-database-and-user.sql). Move it to the server over a secure
   channel, install, then DELETE it from the server and from anywhere it was copied. Never e-mail it.
3. The short version, in an Administrator PowerShell on the server (the domain is already in the package):
      cd <this folder>
      Get-ChildItem -Recurse | Unblock-File
      Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
      cmd /c "mysql -u root -p < sql\\01-create-database-and-user.sql"
      .\\install-server.ps1 -Check
      .\\install-server.ps1
   then add https (guide, step 8) and sign in at https://${domain} as the platform owner (the login is in config\\application.yml).
4. The DNS record for ${domain} must point at the server's public address before https can be issued.
`);

// zip
mkdirSync(resolve(out, '..'), { recursive: true });
if (existsSync(out)) rmSync(out);
execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${pkg}\\*' -DestinationPath '${resolve(out)}' -CompressionLevel Optimal`]);
rmSync(stage, { recursive: true, force: true });
console.log('Wrote', resolve(out));
