import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { OrgField, OrgKind, SECTIONS } from './sections';

/** Full-page form for a company or a branch. */
@Component({
  imports: [FormsModule, RouterLink, FormHead, Icon],
  template: `
    <div class="mx-auto max-w-5xl">
      <app-form-head [icon]="id ? 'pencil' : 'plus'" [title]="(id ? 'Edit ' : 'New ') + noun"
        [subtitle]="kind === 'branches' ? 'Branch of ' + companyName : 'A legal entity with its own books'" [back]="back" />
      @if (error()) { <div class="error mb-4" role="alert">{{ error() }}</div> }
      @if (model(); as m) {
        <form #form="ngForm" (ngSubmit)="save(form.valid)" novalidate class="space-y-4">
          @for (s of sections; track s.title) {
            <section class="section">
              <h2 class="flex items-center gap-2"><app-icon [name]="s.icon" class="text-[var(--primary)]" /> {{ s.title }}</h2>
              <div class="grid gap-4 sm:grid-cols-2">
                @for (f of visible(s.fields); track f.key) {
                  @if (f.type === 'checkbox') {
                    <label class="flex cursor-pointer items-center gap-3 self-end rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700">
                      <input type="checkbox" class="h-4 w-4 accent-[var(--primary)]" [name]="f.key" [attr.name]="f.key" [(ngModel)]="m[f.key]" /> {{ f.label }}</label>
                  } @else {
                    <label class="block" [class.sm:col-span-2]="f.type === 'textarea'">
                      <span class="label">{{ f.label }}@if (f.required) { <span class="text-red-600">*</span> }</span>
                      @if (f.type === 'select') {
                        <select class="input !py-2.5" #control="ngModel" [name]="f.key" [attr.name]="f.key" [(ngModel)]="m[f.key]" [required]="!!f.required">
                          <option [ngValue]="null">Select…</option>
                          @for (o of options()[f.options!] ?? []; track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }
                        </select>
                        @if (control.invalid && tried()) { <span class="mt-1 block text-xs text-red-600">{{ f.label }} is required</span> }
                      } @else if (f.type === 'textarea') {
                        <textarea class="input" rows="3" [name]="f.key" [attr.name]="f.key" [(ngModel)]="m[f.key]" [attr.maxlength]="f.max"></textarea>
                      } @else {
                        <input class="input !py-2.5" #control="ngModel" [type]="f.type ?? 'text'" [name]="f.key" [attr.name]="f.key" [(ngModel)]="m[f.key]"
                          [required]="!!f.required" [email]="f.type === 'email' && !!m[f.key]" [attr.maxlength]="f.max" />
                        @if (control.invalid && (control.touched || tried())) {
                          <span class="mt-1 block text-xs text-red-600">{{ control.errors?.['required'] ? f.label + ' is required' : 'Enter a valid email address' }}</span>
                        }
                      }
                      @if (f.hint) { <span class="hint">{{ f.hint }}</span> }
                    </label>
                  }
                }
              </div>
            </section>
          }
          <div class="modal-foot sticky bottom-0 rounded-xl border shadow-lg">
            <a [routerLink]="back" class="btn-light">Cancel</a>
            <button class="btn min-w-36" [disabled]="busy()">{{ busy() ? 'Saving…' : id ? 'Save changes' : 'Create ' + noun }}</button>
          </div>
        </form>
      }
    </div>
  `,
})
export class OrganisationForm implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly kind: OrgKind = this.route.snapshot.data['kind'];
  readonly id = this.route.snapshot.paramMap.get('id');
  readonly noun = this.kind === 'companies' ? 'company' : 'branch';
  readonly sections = SECTIONS[this.kind];
  readonly back = this.id ? `/${this.kind}/${this.id}` : `/m/${this.kind}`;
  readonly companyName = this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.name ?? '';
  readonly model = signal<Record<string, any> | null>(null);
  readonly options = signal<Record<string, { id: any; name: string }[]>>({});
  readonly error = signal('');
  readonly busy = signal(false);
  readonly tried = signal(false);

  visible(fields: OrgField[]): OrgField[] {
    return fields.filter(f => !f.createOnly || !this.id);
  }

  async ngOnInit(): Promise<void> {
    try {
      if (this.kind === 'companies') this.options.set(await firstValueFrom(this.http.get<any>('/api/public/lookups')));
      if (!this.id) {
        const empty = Object.fromEntries(this.sections.flatMap(s => s.fields).map(f => [f.key, f.type === 'checkbox' ? f.key === 'active' : null]));
        this.model.set(empty);
        return;
      }
      const found = await firstValueFrom(this.http.get<any>(`/api/${this.kind}/${this.id}`));
      this.model.set({ ...(this.kind === 'companies' ? found.company : found) });
    } catch (e) {
      this.error.set(message(e));
    }
  }

  async save(valid: boolean | null): Promise<void> {
    this.tried.set(true);
    if (!valid) {
      this.error.set('Fill in the fields marked in red');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    // An empty box means "not recorded", not an empty value.
    const body = Object.fromEntries(Object.entries(this.model()!).map(([k, v]) => [k, v === '' ? null : v]));
    try {
      const saved = await firstValueFrom(this.id
        ? this.http.put<{ id: number }>(`/api/${this.kind}/${this.id}`, body)
        : this.http.post<{ id: number }>(`/api/${this.kind}`, body));
      await this.session.load(); // the switcher and printed headings use these details
      this.toast.success('Saved');
      await this.router.navigateByUrl(`/${this.kind}/${saved.id}`);
    } catch (e) {
      this.error.set(message(e));
      this.busy.set(false);
    }
  }
}
