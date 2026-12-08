import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Key { id: number; name: string; prefix: string; readOnly: boolean; actsAs: string; createdAt: string; expiresAt: string | null; lastUsedAt: string | null; revoked: boolean }

@Component({
  imports: [FormsModule, FormHead],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="key" title="System keys" subtitle="Let another program use this company through the API" />
      @if (secret()) {
        <section class="section border-2 !border-amber-400">
          <h2>Your new key: copy it now</h2>
          <code class="block rounded-lg bg-slate-100 p-3 break-all dark:bg-slate-800">{{ secret() }}</code>
          <p class="hint">It is not shown again. Send it as <b>Authorization: Bearer &lt;key&gt;</b>, with X-Branch-Id to create things.</p>
          <button class="btn-light mt-2" (click)="secret.set('')">I have copied it</button>
        </section>
      }
      @if (canCreate) {
        <form class="section flex flex-wrap items-end gap-3" (ngSubmit)="create()">
          <label class="min-w-56"><span class="label">What is it for?</span><input class="input" name="name" [(ngModel)]="form.name" required maxlength="80" /></label>
          <label><span class="label">May it change things?</span><select class="input" name="readOnly" [(ngModel)]="form.readOnly"><option [ngValue]="true">Read only</option><option [ngValue]="false">Read and write</option></select></label>
          <label><span class="label">Valid for (days)</span><input type="number" min="1" max="3650" class="input !w-32" name="days" [(ngModel)]="form.days" /></label>
          <button class="btn">Create key</button>
        </form>
      }
      <section class="section overflow-x-auto">
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Name</th><th class="p-2">Starts with</th><th class="p-2">Access</th><th class="p-2">Acts as</th><th class="p-2">Expires</th><th class="p-2">Last used</th><th class="p-2"></th></tr></thead>
          <tbody>
            @for (k of keys(); track k.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800" [class.opacity-50]="k.revoked"><td class="p-2 font-medium">{{ k.name }}</td><td class="p-2"><code>{{ k.prefix }}…</code></td><td class="p-2">{{ k.readOnly ? 'Read only' : 'Read and write' }}</td>
                <td class="p-2 text-xs">{{ k.actsAs }}</td><td class="p-2">{{ k.expiresAt?.slice(0, 10) ?? 'Never' }}</td><td class="p-2">{{ k.lastUsedAt?.slice(0, 16) ?? 'Not yet' }}</td>
                <td class="p-2 text-right">@if (k.revoked) { <span class="badge badge-red">revoked</span> } @else if (canDelete) { <button class="btn-light" (click)="revoke(k)">Revoke</button> }</td></tr>
            } @empty { <tr><td colspan="7" class="p-3 text-slate-500">No keys yet.</td></tr> }
          </tbody>
        </table>
        <p class="hint">A key can do no more than the person who made it, and never reaches users, roles, settings or logs. If that person is deactivated, the key stops.</p>
      </section>
    </div>
  `,
})
export class SystemKeys implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canCreate = this.session.can('SET.APIKEY.CREATE');
  readonly canDelete = this.session.can('SET.APIKEY.DELETE');
  readonly keys = signal<Key[]>([]);
  readonly secret = signal('');
  form = { name: '', readOnly: true, days: 365 as number | null };

  ngOnInit(): void {
    this.load();
  }

  async create(): Promise<void> {
    try {
      this.secret.set((await firstValueFrom(this.http.post<{ key: string }>('/api/api-keys', this.form))).key);
      this.form = { ...this.form, name: '' };
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async revoke(k: Key): Promise<void> {
    if (!confirm(`Revoke ${k.name}? Programs using it stop working at once.`)) return;
    try {
      await firstValueFrom(this.http.delete(`/api/api-keys/${k.id}`));
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async load(): Promise<void> {
    try {
      this.keys.set(await firstValueFrom(this.http.get<Key[]>('/api/api-keys')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
