import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Field { key: string; label: string; type: string; secret: boolean; value: string | null; options: string[] | null }
interface ProviderType { id: string; label: string; fields: Field[] }
interface Provider { id: number; name: string; providerType: string; typeLabel: string; senderId: string | null; costPerSms: number; settings: Record<string, string>; storedSecrets: string[]; defaultProvider: boolean; active: boolean }
interface View { types: ProviderType[]; providers: Provider[] }
interface Form { id: number | null; name: string; providerType: string; senderId: string; costPerSms: number; values: Record<string, string>; defaultProvider: boolean; active: boolean }

/** System owner: the SMS gateways that messages go through. */
@Component({
  imports: [FormsModule, FormHead, Icon],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="mail" title="SMS gateways" subtitle="Connect Nhume, eSolutions, Twilio, Africa's Talking or any other gateway, then sell credits to organisations" />
      <section class="section">
        <h2>Your gateways</h2>
        @for (p of view()?.providers; track p.id) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-3 last:border-0 dark:border-slate-800">
            <span class="flex rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><app-icon name="mail" /></span>
            <div class="mr-auto">
              <div class="font-semibold">{{ p.name }}
                @if (p.defaultProvider) { <span class="badge badge-green ml-1">Default</span> }
                @if (!p.active) { <span class="badge badge-red ml-1">Off</span> }
              </div>
              <div class="text-slate-500">{{ p.typeLabel }} · sender {{ p.senderId || 'none' }} · costs you {{ p.costPerSms }} a message</div>
            </div>
            @if (canEdit) {
              <button class="btn-light" (click)="test(p)" [disabled]="busy()">Send a test</button>
              <button class="action" (click)="edit(p)" aria-label="Edit"><app-icon name="pencil" /></button>
              <button class="action" (click)="remove(p)" aria-label="Delete"><app-icon name="trash" /></button>
            }
          </div>
        } @empty { <p class="text-slate-500">No gateway yet. Choose one below.</p> }
        @if (canEdit && view()?.providers?.length) {
          <label class="mt-4 block max-w-sm"><span class="label">Test messages go to this number</span><input class="input" [(ngModel)]="testTo" name="testTo" placeholder="0771234567" /></label>
        }
        @if (result(); as r) { <p class="mt-3 rounded-lg p-3" [class]="r.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'">{{ r.text }}</p> }
      </section>
      @if (canEdit) {
        <section class="section">
          <h2>Add a gateway</h2>
          <div class="grid gap-3 sm:grid-cols-3">
            @for (t of view()?.types; track t.id) {
              <button class="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:-translate-y-0.5 hover:border-[var(--primary)] hover:shadow-md dark:border-slate-800" (click)="add(t)">
                <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-bold text-white" style="background: linear-gradient(135deg, var(--sidebar), var(--sidebar-end))">{{ t.label[0] }}</span>
                <span class="font-medium">{{ t.label }}</span>
              </button>
            }
          </div>
          <p class="hint mt-3">Any other gateway that takes a web request can be connected with "Custom API". Keys are stored encrypted and never shown again.</p>
        </section>
      }
    </div>

    @if (form(); as f) {
      <div class="modal-backdrop">
        <form class="modal max-w-xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="mail" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ type()?.label }}</h2><p class="text-sm text-white/80">Keys are stored encrypted and never shown again</p></div>
            <button type="button" class="modal-close" (click)="form.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="grid gap-4 overflow-y-auto p-6 sm:grid-cols-2">
            <label><span class="label">Name *</span><input class="input" name="name" [(ngModel)]="f.name" required maxlength="80" /></label>
            <label><span class="label">Sender name or number</span><input class="input" name="senderId" [(ngModel)]="f.senderId" maxlength="20" /><span class="hint">What the client sees. Some gateways need it registered first.</span></label>
            <label><span class="label">What a message costs you</span><input type="number" step="any" min="0" class="input" name="costPerSms" [(ngModel)]="f.costPerSms" /><span class="hint">Used to work out your margin.</span></label>
            <span></span>
            @for (field of type()?.fields; track field.key) {
              <label [class.sm:col-span-2]="field.type === 'textarea' || field.secret"><span class="label">{{ field.label }}</span>
                @switch (field.type) {
                  @case ('select') { <select class="input" [name]="field.key" [attr.name]="field.key" [(ngModel)]="f.values[field.key]">@for (o of field.options; track o) { <option [value]="o">{{ o }}</option> }</select> }
                  @case ('textarea') { <textarea class="input font-mono text-xs" rows="4" [name]="field.key" [attr.name]="field.key" [(ngModel)]="f.values[field.key]"></textarea> }
                  @default { <input class="input" [type]="field.type" [name]="field.key" [attr.name]="field.key" [(ngModel)]="f.values[field.key]" autocomplete="new-password" [placeholder]="stored(field.key) ? 'Stored. Leave empty to keep' : ''" /> }
                }
              </label>
            }
            <label class="flex items-center gap-2"><input type="checkbox" name="defaultProvider" [(ngModel)]="f.defaultProvider" /> Default gateway</label>
            <label class="flex items-center gap-2"><input type="checkbox" name="active" [(ngModel)]="f.active" /> Active</label>
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="form.set(null)">Cancel</button><button class="btn" [disabled]="busy()">Save</button></div>
        </form>
      </div>
    }
  `,
})
export class SmsProviders implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canEdit = inject(Session).can('PLT.SMS.EDIT');
  readonly view = signal<View | null>(null);
  readonly form = signal<Form | null>(null);
  readonly busy = signal(false);
  readonly result = signal<{ ok: boolean; text: string } | null>(null);
  testTo = '';

  ngOnInit(): void { this.load(); }

  type(): ProviderType | undefined { return this.view()?.types.find(t => t.id === this.form()?.providerType); }
  stored(key: string): boolean { return !!this.view()?.providers.find(p => p.id === this.form()?.id)?.storedSecrets.includes(key); }

  add(t: ProviderType): void {
    this.form.set({ id: null, name: t.label, providerType: t.id, senderId: '', costPerSms: 0, defaultProvider: !this.view()?.providers.length, active: true,
      values: Object.fromEntries(t.fields.map(f => [f.key, f.value ?? ''])) });
  }

  edit(p: Provider): void {
    this.form.set({ id: p.id, name: p.name, providerType: p.providerType, senderId: p.senderId ?? '', costPerSms: p.costPerSms, values: { ...p.settings }, defaultProvider: p.defaultProvider, active: p.active });
  }

  save(): Promise<void> {
    const f = this.form()!;
    const body = { ...f, values: Object.fromEntries(Object.entries(f.values).map(([k, v]) => [k, v == null ? '' : String(v)])) };
    return this.run(async () => {
      await firstValueFrom(f.id ? this.http.put(`/api/platform/sms/${f.id}`, body) : this.http.post('/api/platform/sms', body));
      this.form.set(null);
      this.toast.success('Saved');
      await this.load();
    });
  }

  test(p: Provider): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ ok: boolean; message?: string; balance?: string }>(`/api/platform/sms/${p.id}/test`, { to: this.testTo }));
      this.result.set({ ok: r.ok, text: r.ok ? `Sent through ${p.name}.${r.balance ? ' The gateway says it has ' + r.balance + ' left.' : ''}` : `${p.name} refused it: ${r.message}` });
    });
  }

  remove(p: Provider): Promise<void> | void {
    if (!confirm(`Delete ${p.name}?`)) return;
    return this.run(async () => { await firstValueFrom(this.http.delete(`/api/platform/sms/${p.id}`)); await this.load(); });
  }

  private async load(): Promise<void> {
    try { this.view.set(await firstValueFrom(this.http.get<View>('/api/platform/sms'))); } catch (e) { this.toast.error(message(e)); }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try { await work(); } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }
}
