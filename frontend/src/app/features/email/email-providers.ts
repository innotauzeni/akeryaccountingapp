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
interface Provider {
  id: number; name: string; providerType: string; typeLabel: string; fromAddress: string; fromName: string | null;
  settings: Record<string, string>; storedSecrets: string[]; defaultSender: boolean; active: boolean;
}
interface View { types: ProviderType[]; providers: Provider[]; verifyEmail: boolean }
interface Form { id: number | null; name: string; providerType: string; fromAddress: string; fromName: string; values: Record<string, string>; defaultSender: boolean; active: boolean }

/** System owner: the services that send the platform's email. */
@Component({
  imports: [FormsModule, FormHead, Icon],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="mail" title="Email providers" subtitle="Send sign-up codes and resell email to organisations" />

      <section class="section flex flex-wrap items-center gap-3">
        <div class="mr-auto">
          <h3 class="font-bold">Verify email addresses at sign-up</h3>
          <p class="text-slate-500">
            @if (!hasDefault()) { Takes effect once a default provider is set up. }
            @else { New organisations must enter a 6-digit code sent to their email. }
          </p>
        </div>
        <label class="flex items-center gap-2 font-medium">
          <input type="checkbox" class="h-5 w-5" [checked]="view()?.verifyEmail" [disabled]="!canEdit" (change)="verification($any($event.target).checked)" />
          Required
        </label>
      </section>

      <section class="section">
        <h2>Your providers</h2>
        @for (p of view()?.providers; track p.id) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-3 last:border-0 dark:border-slate-800">
            <span class="flex rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><app-icon name="mail" /></span>
            <div class="mr-auto">
              <div class="font-semibold">{{ p.name }}
                @if (p.defaultSender) { <span class="badge badge-green ml-1">Default</span> }
                @if (!p.active) { <span class="badge badge-red ml-1">Off</span> }
              </div>
              <div class="text-slate-500">{{ p.typeLabel }} · {{ p.fromAddress }}</div>
            </div>
            @if (canEdit) {
              <button class="btn-light" (click)="test(p)" [disabled]="busy()">Send test</button>
              <button class="action" (click)="edit(p)" aria-label="Edit"><app-icon name="pencil" /></button>
              <button class="action" (click)="remove(p)" aria-label="Delete"><app-icon name="trash" /></button>
            }
          </div>
        } @empty {
          <p class="text-slate-500">No provider yet. Choose one below.</p>
        }
        @if (canEdit && view()?.providers?.length) {
          <label class="mt-4 block max-w-sm"><span class="label">Test emails go to</span><input type="email" class="input" [(ngModel)]="testTo" name="testTo" /></label>
        }
      </section>

      @if (canEdit) {
        <section class="section">
          <h2>Add a provider</h2>
          <div class="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            @for (t of view()?.types; track t.id) {
              <button class="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:-translate-y-0.5 hover:border-[var(--primary)] hover:shadow-md dark:border-slate-800" (click)="add(t)">
                <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-bold text-white" style="background: linear-gradient(135deg, var(--sidebar), var(--sidebar-end))">{{ t.label[0] }}</span>
                <span class="font-medium">{{ t.label }}</span>
              </button>
            }
          </div>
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
            <label><span class="label">From name</span><input class="input" name="fromName" [(ngModel)]="f.fromName" maxlength="100" /></label>
            <label class="sm:col-span-2"><span class="label">From address *</span><input type="email" class="input" name="fromAddress" [(ngModel)]="f.fromAddress" required />
              <span class="hint">Must be an address or domain verified with the provider.</span></label>
            @for (field of type()?.fields; track field.key) {
              <label [class.sm:col-span-2]="field.type === 'textarea' || field.secret"><span class="label">{{ field.label }}</span>
                @switch (field.type) {
                  @case ('select') {
                    <select class="input" [name]="field.key" [attr.name]="field.key" [(ngModel)]="f.values[field.key]">
                      @for (o of field.options; track o) { <option [value]="o">{{ o }}</option> }
                    </select>
                  }
                  @case ('textarea') { <textarea class="input font-mono text-xs" rows="4" [name]="field.key" [attr.name]="field.key" [(ngModel)]="f.values[field.key]"></textarea> }
                  @default {
                    <input class="input" [type]="field.type" [name]="field.key" [attr.name]="field.key" [(ngModel)]="f.values[field.key]" autocomplete="new-password"
                      [placeholder]="stored(field.key) ? 'Stored. Leave empty to keep' : ''" />
                  }
                }
              </label>
            }
            <label class="flex items-center gap-2"><input type="checkbox" name="defaultSender" [(ngModel)]="f.defaultSender" /> Default sender</label>
            <label class="flex items-center gap-2"><input type="checkbox" name="active" [(ngModel)]="f.active" /> Active</label>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="form.set(null)">Cancel</button>
            <button class="btn" [disabled]="busy()">Save</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class EmailProviders implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canEdit = this.session.can('PLT.EMAIL.EDIT');
  readonly view = signal<View | null>(null);
  readonly form = signal<Form | null>(null);
  readonly busy = signal(false);
  testTo = this.session.me()?.email ?? '';

  ngOnInit(): void {
    this.load();
  }

  hasDefault(): boolean {
    return !!this.view()?.providers.some(p => p.defaultSender && p.active);
  }

  type(): ProviderType | undefined {
    return this.view()?.types.find(t => t.id === this.form()?.providerType);
  }

  stored(key: string): boolean {
    return !!this.view()?.providers.find(p => p.id === this.form()?.id)?.storedSecrets.includes(key);
  }

  add(type: ProviderType): void {
    this.form.set({
      id: null, name: type.label, providerType: type.id, fromAddress: '', fromName: '', defaultSender: !this.hasDefault(), active: true,
      values: Object.fromEntries(type.fields.map(f => [f.key, f.value ?? ''])),
    });
  }

  edit(p: Provider): void {
    this.form.set({
      id: p.id, name: p.name, providerType: p.providerType, fromAddress: p.fromAddress, fromName: p.fromName ?? '',
      values: { ...p.settings }, defaultSender: p.defaultSender, active: p.active,
    });
  }

  save(): Promise<void> {
    const f = this.form()!;
    // Number inputs give numbers; the server expects text.
    const body = { ...f, values: Object.fromEntries(Object.entries(f.values).map(([k, v]) => [k, v == null ? '' : String(v)])) };
    return this.run(async () => {
      await firstValueFrom(f.id ? this.http.put(`/api/platform/email/${f.id}`, body) : this.http.post('/api/platform/email', body));
      this.form.set(null);
      this.toast.success('Saved');
      await this.load();
    });
  }

  test(p: Provider): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/platform/email/${p.id}/test`, { to: this.testTo }));
      this.toast.success(`Sent to ${this.testTo}`);
    });
  }

  remove(p: Provider): Promise<void> | void {
    if (!confirm(`Delete ${p.name}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/platform/email/${p.id}`));
      await this.load();
    });
  }

  verification(verifyEmail: boolean): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put('/api/platform/email/options', { verifyEmail }));
      this.toast.success('Saved');
      await this.load();
    });
  }

  private async load(): Promise<void> {
    try {
      this.view.set(await firstValueFrom(this.http.get<View>('/api/platform/email')));
    } catch (e) {
      this.toast.error(message(e));
    }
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
