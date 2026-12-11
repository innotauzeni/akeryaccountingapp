import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { sizeText } from '../../shared/attachments';
import { Toast } from '../../shared/toast';

interface Config { provider: 'LOCAL' | 'S3'; localPath: string | null; endpoint: string | null; region: string | null; bucket: string | null; accessKey: string | null; hasSecret: boolean; pathStyle: boolean; maxFileMb: number }
interface Org { tenantId: number; organisation: string; files: number; bytes: number; plan: string | null; includedGb: number | null; pricePerGb: number | null; capGb: number | null; usedGb: number; overGb: number; charge: number }

const PRESETS: { name: string; endpoint: string; region: string; hint: string }[] = [
  { name: 'Cloudflare R2', endpoint: 'https://<account id>.r2.cloudflarestorage.com', region: 'auto', hint: 'Account ID is on the R2 overview page. Create an API token with Object Read & Write, and copy its Access Key ID and Secret Access Key.' },
  { name: 'Amazon S3', endpoint: '', region: 'us-east-1', hint: 'Leave the endpoint empty and set the bucket\'s region. Use an IAM user that can read, write and delete in the bucket.' },
  { name: 'Backblaze B2', endpoint: 'https://s3.<region>.backblazeb2.com', region: '<region>', hint: 'Create an application key limited to the bucket; use its keyID and applicationKey.' },
  { name: 'Wasabi', endpoint: 'https://s3.<region>.wasabisys.com', region: '<region>', hint: 'Create an access key under Access Keys.' },
  { name: 'DigitalOcean Spaces', endpoint: 'https://<region>.digitaloceanspaces.com', region: '<region>', hint: 'Create a Spaces access key under API.' },
  { name: 'MinIO (your own server)', endpoint: 'http://your-server:9000', region: 'us-east-1', hint: 'Turn path-style on.' },
];

@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="settings" title="File storage" subtitle="Where every organisation's documents are kept, and who is using how much" />
      @if (config(); as c) {
        <section class="section">
          <h2>Where files are kept</h2>
          <p class="hint mb-3">Each company gets a folder named after it, with a folder for each branch inside. Files already saved stay where they were saved, so changing this never strands them.</p>
          <form (ngSubmit)="save()">
            <div class="mb-3 flex flex-wrap gap-4">
              <label class="flex items-center gap-2"><input type="radio" name="provider" value="LOCAL" [(ngModel)]="c.provider" /> This server's disk</label>
              <label class="flex items-center gap-2"><input type="radio" name="provider" value="S3" [(ngModel)]="c.provider" /> A cloud bucket (Cloudflare R2, Amazon S3, Backblaze, Wasabi, Spaces, MinIO)</label>
            </div>
            @if (c.provider === 'LOCAL') {
              <label class="block max-w-xl"><span class="label">Folder on the server (empty = the default)</span><input class="input" name="localPath" [(ngModel)]="c.localPath" placeholder="C:\akery\storage" /></label>
              <p class="hint mt-2">Fine for one server. With several servers, use a bucket, or point every server at the same shared disk.</p>
            } @else {
              <div class="mb-3 flex flex-wrap gap-2">@for (p of presets; track p.name) { <button type="button" class="btn-light" (click)="preset(p)">{{ p.name }}</button> }</div>
              @if (hint()) { <p class="mb-3 rounded-lg bg-sky-50 p-3 text-sky-800 dark:bg-sky-950 dark:text-sky-200">{{ hint() }}</p> }
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="sm:col-span-2"><span class="label">Endpoint</span><input class="input" name="endpoint" [(ngModel)]="c.endpoint" placeholder="https://…" /></label>
                <label><span class="label">Region</span><input class="input" name="region" [(ngModel)]="c.region" /></label>
                <label><span class="label">Bucket name</span><input class="input" name="bucket" [(ngModel)]="c.bucket" /></label>
                <label><span class="label">Access key ID</span><input class="input" name="accessKey" [(ngModel)]="c.accessKey" autocomplete="off" /></label>
                <label><span class="label">Secret access key {{ c.hasSecret ? '(saved: leave empty to keep it)' : '' }}</span><input type="password" class="input" name="secretKey" [(ngModel)]="secret" autocomplete="new-password" /></label>
                <label class="flex items-center gap-2"><input type="checkbox" name="pathStyle" [(ngModel)]="c.pathStyle" /> Path-style addressing (leave on unless the provider needs it off)</label>
              </div>
            }
            <label class="mt-3 block max-w-xs"><span class="label">Largest file allowed (MB)</span><input type="number" min="1" max="50" class="input" name="maxFileMb" [(ngModel)]="c.maxFileMb" /></label>
            <div class="mt-4 flex gap-2"><button class="btn">Save</button><button type="button" class="btn-light" (click)="test()">Test the saved settings</button></div>
            @if (result(); as r) { <p class="mt-3 rounded-lg p-3" [class]="r.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'">{{ r.message }}</p> }
          </form>
        </section>
      }
      <section class="section">
        <h2>Who stores what</h2>
        <p class="mb-2">Total stored: <b>{{ size(totalBytes()) }}</b>. Extra space to charge this month: <b>{{ extra() | number: '1.2-2' }} USD</b>. Billing adds it as its own invoice when you generate the month's invoices.</p>
        <div class="overflow-x-auto"><table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-3">Organisation</th><th class="p-3">Plan</th><th class="p-3 text-right">Files</th><th class="p-3 text-right">Used</th><th class="p-3 text-right">Included</th><th class="p-3 text-right">Extra</th><th class="p-3 text-right">To charge</th><th class="p-3">Limit (GB)</th></tr></thead>
          <tbody>
            @for (o of orgs(); track o.tenantId) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                <td class="p-3">{{ o.organisation }}</td><td class="p-3">{{ o.plan ?? '—' }}</td><td class="p-3 text-right">{{ o.files }}</td><td class="p-3 text-right">{{ size(o.bytes) }}</td>
                <td class="p-3 text-right">{{ o.includedGb === null ? '—' : (o.includedGb | number: '1.0-2') + ' GB' }}</td><td class="p-3 text-right">{{ o.overGb | number: '1.0-1' }} GB</td>
                <td class="p-3 text-right font-medium">{{ o.charge | number: '1.2-2' }}</td>
                <td class="p-3"><input type="number" min="0" step="any" class="input !w-24" [name]="'cap' + o.tenantId" [(ngModel)]="o.capGb" placeholder="none" /> <button class="btn-light" (click)="cap(o)">Set</button></td>
              </tr>
            } @empty { <tr><td class="p-3 text-slate-500" colspan="8">No organisations yet.</td></tr> }
          </tbody>
        </table></div>
        <p class="hint mt-2">A limit stops that organisation's uploads when it is reached. Leave it empty for no limit; space beyond the plan is then billed. The price per extra GB and the space each plan includes are set under Subscriptions &amp; Revenue.</p>
      </section>
    </div>
  `,
})
export class PlatformStorage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly config = signal<Config | null>(null);
  readonly orgs = signal<Org[]>([]);
  readonly totalBytes = signal(0);
  readonly extra = signal(0);
  readonly result = signal<{ ok: boolean; message: string } | null>(null);
  readonly hint = signal('');
  readonly presets = PRESETS;
  readonly size = sizeText;
  secret = '';

  ngOnInit(): void {
    this.load();
  }

  preset(p: { endpoint: string; region: string; hint: string }): void {
    const c = this.config();
    if (!c) { return; }
    c.endpoint = p.endpoint;
    c.region = p.region;
    this.hint.set(p.hint);
  }

  async save(): Promise<void> {
    const c = this.config();
    if (!c) { return; }
    try {
      await firstValueFrom(this.http.put('/api/platform/storage', { ...c, secretKey: this.secret }));
      this.secret = '';
      this.toast.success('Saved. Use "Test the saved settings" to check it works.');
      await this.load();
    } catch (e) { this.toast.error(message(e)); }
  }

  async test(): Promise<void> {
    try { this.result.set(await firstValueFrom(this.http.post<{ ok: boolean; message: string }>('/api/platform/storage/test', {}))); } catch (e) { this.toast.error(message(e)); }
  }

  async cap(o: Org): Promise<void> {
    try {
      await firstValueFrom(this.http.put(`/api/platform/storage/cap/${o.tenantId}`, { capGb: o.capGb === null || (o.capGb as unknown) === '' ? null : o.capGb }));
      this.toast.success('Limit saved');
    } catch (e) { this.toast.error(message(e)); }
  }

  private async load(): Promise<void> {
    try {
      this.config.set(await firstValueFrom(this.http.get<Config>('/api/platform/storage')));
      const u = await firstValueFrom(this.http.get<{ organisations: Org[]; totalBytes: number; extraCharge: number }>('/api/platform/storage/usage'));
      this.orgs.set(u.organisations);
      this.totalBytes.set(u.totalBytes);
      this.extra.set(u.extraCharge);
    } catch (e) { this.toast.error(message(e)); }
  }
}
