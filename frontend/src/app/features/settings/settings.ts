import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { applyBranding } from '../../core/branding';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Definition { settingKey: string; groupName: string; label: string; valueType: string; defaultValue: string; options: string | null; help: string | null }
type Scope = 'ORGANISATION' | 'COMPANY' | 'BRANCH';
interface View { definitions: Definition[]; values: Record<string, string>; stored: Record<Scope, Record<string, string>> }

const GROUPS: Record<string, { icon: string; about: string }> = {
  Branding: { icon: 'building', about: 'Your name, logo and tab icon' },
  'Sign-in page': { icon: 'key', about: 'What people see before signing in' },
  Colours: { icon: 'palette', about: 'Pick a ready-made theme or your own colours' },
  Appearance: { icon: 'monitor', about: 'Buttons, panels, font and spacing' },
  Layout: { icon: 'columns', about: 'Menu width, list length and start page' },
  Printing: { icon: 'print', about: 'Letterhead for invoices and reports' },
  Security: { icon: 'shield', about: 'Protecting signed-in sessions' },
};

const PRESETS = [
  { name: 'Akery', values: ['#0b2a66', '#0f3274', '#061a45', '#0b2a66'] },
  { name: 'Violet', values: ['#4f46e5', '#667eea', '#764ba2', '#5b63e6'] },
  { name: 'Ocean', values: ['#0369a1', '#0ea5e9', '#1e3a8a', '#0369a1'] },
  { name: 'Emerald', values: ['#047857', '#10b981', '#064e3b', '#047857'] },
  { name: 'Sunset', values: ['#c2410c', '#f97316', '#9d174d', '#c2410c'] },
  { name: 'Graphite', values: ['#334155', '#334155', '#0f172a', '#334155'] },
  { name: 'Rose', values: ['#be123c', '#f43f5e', '#7e22ce', '#be123c'] },
];
const PRESET_KEYS = ['theme.primary', 'theme.sidebar', 'theme.sidebarEnd', 'theme.tableHeader'];

@Component({
  imports: [Icon, RouterLink],
  template: `
    <div class="page-head">
      <app-icon name="settings" class="!h-8 !w-8 text-indigo-500" />
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">General settings</h1>
        <p class="text-slate-500">Make the system look and behave the way your business wants. Changes preview at once.</p>
      </div>
      <div role="group" aria-label="Apply to" class="flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
        @for (s of scopes(); track s.key) {
          <button type="button" class="cursor-pointer rounded-lg px-3 py-1.5 font-medium transition"
            [class]="scope() === s.key ? 'bg-white text-indigo-600 shadow dark:bg-slate-900' : 'text-slate-500'"
            [attr.aria-pressed]="scope() === s.key" (click)="changeScope(s.key)">{{ s.label }}</button>
        }
      </div>
    </div>

    <div class="grid items-start gap-4 lg:grid-cols-[15rem_1fr] xl:grid-cols-[15rem_1fr_20rem]">
      <nav class="card space-y-1 !p-2 lg:sticky lg:top-24" aria-label="Setting groups">
        @for (g of groups(); track g) {
          <button class="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left transition"
            [class]="group() === g ? 'text-white shadow bg-[var(--primary)]' : 'hover:bg-slate-100 dark:hover:bg-slate-800'" (click)="group.set(g)">
            <app-icon [name]="meta[g]?.icon ?? 'settings'" /> <span class="font-medium">{{ g }}</span>
          </button>
        }
        @if (session.can('SET.EMAIL.VIEW')) { <a routerLink="/email-settings" class="menu-item"><app-icon name="mail" /> Email ↗</a> }
        @if (session.can('SET.NUMBERING.VIEW')) { <a routerLink="/m/numbering" class="menu-item"><app-icon name="hash" /> Numbering ↗</a> }
      </nav>

      <div class="min-w-0">
        <div class="section">
          <h2>{{ group() }}</h2>
          <p class="-mt-2 mb-4 text-slate-500">{{ meta[group()]?.about }}</p>

          @if (group() === 'Colours') {
            <div class="mb-5">
              <span class="label">Ready-made themes</span>
              <div class="flex flex-wrap gap-2">
                @for (p of presets; track p.name) {
                  <button type="button" class="action !px-3 !py-2" [disabled]="!canEdit" (click)="preset(p.values)">
                    <span class="mr-2 h-5 w-5 rounded-full" [style.background]="'linear-gradient(135deg,' + p.values[1] + ',' + p.values[2] + ')'"></span>{{ p.name }}
                  </button>
                }
              </div>
            </div>
          }

          <div class="grid gap-4 md:grid-cols-2">
            @for (d of shown(); track d.settingKey) {
              <div class="rounded-xl border border-slate-200 p-4 dark:border-slate-700" [class.md:col-span-2]="d.valueType === 'TEXTAREA' || d.valueType === 'TEXT'">
                <div class="mb-2 flex items-center gap-2">
                  <span class="mr-auto font-semibold">{{ d.label }}</span>
                  @if (changed(d.settingKey)) { <span class="badge badge-amber">Unsaved</span> }
                  @else if (overridden(d.settingKey)) {
                    <button type="button" class="cursor-pointer text-xs text-indigo-600 underline" [disabled]="!canEdit" (click)="reset(d)">Reset</button>
                  }
                </div>
                @switch (d.valueType) {
                  @case ('COLOR') {
                    <div class="flex items-center gap-2">
                      <input type="color" class="h-10 w-14 cursor-pointer rounded border border-slate-300" [attr.aria-label]="d.label" [value]="value(d)" [disabled]="!canEdit" (input)="set(d, $any($event.target).value)" />
                      <input class="input !w-32 font-mono" [attr.aria-label]="d.label + ' code'" [value]="value(d)" [disabled]="!canEdit" maxlength="7" (change)="set(d, $any($event.target).value)" />
                    </div>
                  }
                  @case ('SELECT') {
                    <div class="flex flex-wrap gap-2">
                      @for (o of choices(d); track o.value) {
                        <button type="button" class="cursor-pointer rounded-lg border px-3 py-1.5 transition" [disabled]="!canEdit" [attr.aria-pressed]="value(d) === o.value"
                          [class]="value(d) === o.value ? 'border-transparent text-white bg-[var(--primary)]' : 'border-slate-300 dark:border-slate-600'" (click)="set(d, o.value)">{{ o.label }}</button>
                      }
                    </div>
                  }
                  @case ('NUMBER') {
                    <div class="flex items-center gap-3">
                      <input type="range" class="flex-1 accent-[var(--primary)]" [attr.aria-label]="d.label" [min]="limit(d, 0)" [max]="limit(d, 1)" [value]="value(d)" [disabled]="!canEdit" (input)="set(d, $any($event.target).value)" />
                      <input type="number" class="input !w-24" [attr.aria-label]="d.label + ' number'" [min]="limit(d, 0)" [max]="limit(d, 1)" [value]="value(d)" [disabled]="!canEdit" (change)="set(d, $any($event.target).value)" />
                    </div>
                  }
                  @case ('BOOLEAN') {
                    <label class="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" class="h-5 w-5 accent-[var(--primary)]" [checked]="value(d) === 'true'" [disabled]="!canEdit" (change)="set(d, $any($event.target).checked ? 'true' : 'false')" />
                      {{ value(d) === 'true' ? 'Yes' : 'No' }}
                    </label>
                  }
                  @case ('IMAGE') {
                    <div class="flex items-center gap-3">
                      <div class="flex h-16 w-24 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-800">
                        @if (value(d)) { <img [src]="value(d)" alt="" class="max-h-full max-w-full" /> } @else { <span class="text-xs text-slate-400">None</span> }
                      </div>
                      @if (canEdit) {
                        <label class="btn-light"><app-icon name="download" class="rotate-180" /> Upload<input type="file" class="sr-only" accept="image/png,image/jpeg,image/webp" [attr.aria-label]="'Upload ' + d.label" (change)="upload(d, $event)" /></label>
                      }
                    </div>
                  }
                  @case ('TEXTAREA') { <textarea class="input" rows="4" maxlength="1000" [attr.aria-label]="d.label" [value]="value(d)" [disabled]="!canEdit" (input)="set(d, $any($event.target).value)"></textarea> }
                  @case ('ROUTE') {
                    <select class="input" [attr.aria-label]="d.label" [disabled]="!canEdit" (change)="set(d, $any($event.target).value)">
                      @for (r of routes(); track r.route) { <option [value]="r.route" [selected]="r.route === value(d)">{{ r.name }}</option> }
                    </select>
                  }
                  @default { <input class="input" maxlength="200" [attr.aria-label]="d.label" [value]="value(d)" [disabled]="!canEdit" (input)="set(d, $any($event.target).value)" /> }
                }
                @if (d.help) { <p class="hint">{{ d.help }}</p> }
              </div>
            }
          </div>
        </div>
      </div>

      <aside class="hidden xl:sticky xl:top-24 xl:block">
        <div class="card !p-0">
          <div class="border-b border-slate-200 px-4 py-2 font-bold dark:border-slate-800">Preview</div>
          <div class="flex h-56">
            <div class="w-24 space-y-2 p-3 text-xs" style="background: linear-gradient(165deg, var(--sidebar), var(--sidebar-end)); color: var(--sidebar-text)">
              <div class="truncate font-bold">{{ draft()['brand.name'] }}</div>
              <div class="rounded bg-white px-2 py-1 font-semibold text-slate-700">Home</div>
              <div class="px-2 opacity-80">Sales</div><div class="px-2 opacity-80">Reports</div>
            </div>
            <div class="min-w-0 flex-1 space-y-3 bg-slate-100 p-3 dark:bg-slate-950">
              <div class="card !p-2"><div class="font-bold">Invoices</div><div class="text-xs text-slate-500">Sample panel</div></div>
              <table class="w-full overflow-hidden rounded text-xs"><thead class="grid-head"><tr><th class="px-2 py-1 text-left">No.</th><th class="px-2 py-1 text-right">Total</th></tr></thead>
                <tbody class="bg-white dark:bg-slate-900"><tr><td class="px-2 py-1">INV-001</td><td class="px-2 py-1 text-right">115.00</td></tr></tbody></table>
              <button type="button" class="btn w-full text-xs">Button</button>
            </div>
          </div>
        </div>
      </aside>
    </div>

    @if (count()) {
      <div class="sticky bottom-3 z-20 mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-slate-900 px-5 py-3 text-white shadow-2xl">
        <span class="mr-auto">{{ count() }} unsaved {{ count() === 1 ? 'change' : 'changes' }} for {{ scopeLabel() }}</span>
        <button type="button" class="cursor-pointer rounded-lg px-4 py-2 hover:bg-white/10" (click)="discard()">Discard</button>
        <button type="button" class="btn" [disabled]="busy()" (click)="save()">Save changes</button>
      </div>
    }
  `,
})
export class Settings implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly meta = GROUPS;
  readonly presets = PRESETS;
  readonly canEdit = this.session.can('SET.GENERAL.EDIT');

  private readonly view = signal<View | null>(null);
  readonly scope = signal<Scope>(this.session.me()?.branchId ? 'BRANCH' : 'COMPANY');
  readonly group = signal('Branding');
  readonly busy = signal(false);
  private readonly changes = signal<Record<string, string>>({});
  readonly count = computed(() => Object.keys(this.changes()).length);
  readonly groups = computed(() => [...new Set((this.view()?.definitions ?? []).map(d => d.groupName))]);
  readonly shown = computed(() => (this.view()?.definitions ?? []).filter(d => d.groupName === this.group()));
  /** What the screen would look like with the unsaved changes. */
  readonly draft = computed(() => {
    const values = { ...(this.view()?.values ?? {}) };
    for (const [key, value] of Object.entries(this.changes())) if (value) values[key] = value;
    return values;
  });
  readonly scopes = computed(() => {
    const me = this.session.me();
    const company = me?.companies.find(c => c.id === me.companyId);
    const list: { key: Scope; label: string }[] = [];
    if (company?.allBranches) list.push({ key: 'ORGANISATION', label: 'Organisation' }, { key: 'COMPANY', label: 'This company' });
    if (me?.branchId) list.push({ key: 'BRANCH', label: 'This branch' });
    return list;
  });
  readonly scopeLabel = computed(() => this.scopes().find(s => s.key === this.scope())?.label.toLowerCase() ?? '');
  readonly routes = computed(() => [{ route: '/dashboard', name: 'Dashboard' },
    ...(this.session.me()?.menu ?? []).flatMap(s => s.modules.flatMap(m => m.items
      .filter(i => i.route.startsWith('/')).map(i => ({ route: i.route, name: `${m.name} › ${i.name}` }))))]);

  ngOnInit(): void {
    this.load();
  }

  /** Leaving without saving puts the real look back. */
  ngOnDestroy(): void {
    const me = this.session.me();
    if (me) applyBranding(me.settings);
  }

  async load(): Promise<void> {
    try {
      this.view.set(await firstValueFrom(this.http.get<View>('/api/settings')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  value(d: Definition): string {
    return this.changes()[d.settingKey] || this.draft()[d.settingKey] || '';
  }

  choices(d: Definition): { value: string; label: string }[] {
    return (d.options ?? '').split('|').map(o => ({ value: o.split(':')[0], label: o.split(':')[1] }));
  }

  limit(d: Definition, index: 0 | 1): number {
    return Number(d.options?.split(',')[index] ?? (index ? 999 : 0));
  }

  changed(key: string): boolean {
    return key in this.changes();
  }

  overridden(key: string): boolean {
    return key in (this.view()?.stored[this.scope()] ?? {});
  }

  set(d: Definition, value: string): void {
    this.changes.update(c => ({ ...c, [d.settingKey]: value }));
    applyBranding(this.draft());
  }

  preset(values: string[]): void {
    this.changes.update(c => ({ ...c, ...Object.fromEntries(PRESET_KEYS.map((k, i) => [k, values[i]])) }));
    applyBranding(this.draft());
  }

  /** Removes this level's value so the one above applies again. */
  async reset(d: Definition): Promise<void> {
    await this.send({ [d.settingKey]: '' }, 'Back to the inherited value');
  }

  changeScope(scope: Scope): void {
    this.scope.set(scope);
  }

  discard(): void {
    this.changes.set({});
    applyBranding(this.draft());
  }

  upload(d: Definition, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 500_000) {
      this.toast.error('The image must be smaller than 500 KB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => this.set(d, String(reader.result));
    reader.readAsDataURL(file);
  }

  async save(): Promise<void> {
    await this.send(this.changes(), 'Settings saved');
  }

  private async send(changes: Record<string, string>, done: string): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.put(`/api/settings/${this.scope()}`, changes));
      this.changes.update(c => Object.fromEntries(Object.entries(c).filter(([k]) => !(k in changes))));
      await this.session.load();
      await this.load();
      applyBranding(this.draft());
      this.toast.success(done);
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
