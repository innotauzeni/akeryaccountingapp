import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

/** Well known providers only pre-fill the server fields; any SMTP server can be typed in. */
const PROVIDERS = [
  { name: 'Other SMTP server', host: '', port: 587, security: 'STARTTLS' },
  { name: 'Gmail', host: 'smtp.gmail.com', port: 587, security: 'STARTTLS' },
  { name: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, security: 'STARTTLS' },
  { name: 'Zoho Mail', host: 'smtp.zoho.com', port: 465, security: 'SSL' },
];

@Component({
  imports: [FormsModule, FormHead],
  template: `
    <div class="mx-auto max-w-3xl">
      <app-form-head icon="settings" title="Email configuration" subtitle="How this company sends email, such as approval notices" />
      <form class="space-y-4" (ngSubmit)="save()">
        <fieldset class="section" [disabled]="!canSave">
          <h2>Email service provider</h2>
          <select class="input" aria-label="Provider" (change)="preset(+$any($event.target).value)">
            @for (p of providers; track p.name; let i = $index) { <option [value]="i" [selected]="p.host === form.host">{{ p.name }}</option> }
          </select>
        </fieldset>
        <fieldset class="section" [disabled]="!canSave">
          <h2>Server</h2>
          <div class="grid gap-4 md:grid-cols-3">
            <label class="md:col-span-2"><span class="label">SMTP host *</span><input class="input" name="host" [(ngModel)]="form.host" required placeholder="smtp.example.com" /></label>
            <label><span class="label">Port *</span><input type="number" class="input" name="port" [(ngModel)]="form.port" required />
              <span class="hint">587 for STARTTLS, 465 for SSL</span></label>
            <label><span class="label">Security</span>
              <select class="input" name="security" [(ngModel)]="form.security">
                <option value="STARTTLS">STARTTLS</option><option value="SSL">SSL/TLS</option><option value="NONE">None</option>
              </select></label>
            <label><span class="label">Username</span><input class="input" name="username" [(ngModel)]="form.username" autocomplete="off" /></label>
            <label><span class="label">Password</span><input type="password" class="input" name="password" [(ngModel)]="form.password" autocomplete="new-password"
              [placeholder]="hasPassword() ? 'Stored. Leave empty to keep' : 'App password'" /></label>
          </div>
        </fieldset>
        <fieldset class="section" [disabled]="!canSave">
          <h2>Sender</h2>
          <div class="grid gap-4 md:grid-cols-2">
            <label><span class="label">From address *</span><input type="email" class="input" name="fromAddress" [(ngModel)]="form.fromAddress" required /></label>
            <label><span class="label">From name</span><input class="input" name="fromName" [(ngModel)]="form.fromName" maxlength="100" /></label>
            <label class="flex items-center gap-2"><input type="checkbox" name="notifyApprovals" [(ngModel)]="form.notifyApprovals" /> Email approvers when a document needs them</label>
            <label class="flex items-center gap-2"><input type="checkbox" name="active" [(ngModel)]="form.active" /> Active</label>
          </div>
        </fieldset>
        @if (canSave) { <div class="flex justify-end"><button class="btn" [disabled]="busy()">Save configuration</button></div> }
      </form>
      @if (canSave) {
        <form class="section mt-4" (ngSubmit)="test()">
          <h2>Send a test email</h2>
          <div class="flex flex-wrap gap-2">
            <input type="email" class="input max-w-sm" name="to" [(ngModel)]="to" required placeholder="you@example.com" aria-label="Test recipient" />
            <button class="btn-light" [disabled]="busy()">Send test</button>
          </div>
        </form>
      }
    </div>
  `,
})
export class EmailSettings implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly canSave = this.session.can('SET.EMAIL.EDIT');
  readonly providers = PROVIDERS;
  readonly hasPassword = signal(false);
  readonly busy = signal(false);
  readonly loaded = signal(false);
  to = this.session.me()?.email ?? '';
  form = { host: '', port: 587, security: 'STARTTLS', username: '', password: '', fromAddress: '', fromName: '', notifyApprovals: true, active: true };

  ngOnInit(): void {
    this.load();
  }

  private async load(): Promise<void> {
    await this.run(async () => {
      const saved = await firstValueFrom(this.http.get<Record<string, any>>('/api/email-config'));
      this.form = { ...this.form, ...saved, password: '' };
      this.hasPassword.set(!!saved['hasPassword']);
      this.loaded.set(true);
    });
  }

  preset(index: number): void {
    const p = PROVIDERS[index];
    if (p.host) Object.assign(this.form, { host: p.host, port: p.port, security: p.security });
  }

  async save(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.put('/api/email-config', this.form));
      this.toast.success('Saved');
      await this.load();
    });
  }

  async test(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post('/api/email-config/test', { to: this.to }));
      this.toast.success(`Sent to ${this.to}`);
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
