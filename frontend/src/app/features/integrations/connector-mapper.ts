import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { buildSpec, CatalogEntry, Choice, find, fieldPaths, fromCatalog, guessChoices, LINE_FIELDS, listPaths, missing, Plan, Target, TARGETS, TargetField } from './mapper-spec';

interface Row { sel: string; text: string; def: string }
export interface TaxOption { id: number; name: string }

/** Point-and-click mapping: choose what to create (anything Akery can create), then pick which field of the other system fills each of ours. It writes the definition. */
@Component({
  selector: 'app-connector-mapper',
  imports: [FormsModule],
  template: `
    <div class="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <button type="button" class="font-semibold" (click)="open.set(!open())">{{ open() ? '▾' : '▸' }} Map the fields by choosing, without writing JSON</button>
      @if (open()) {
        <p class="hint mt-1">Put a sample of the other system's data in the sample box (use <b>Get a sample from the source</b>, or paste one). Then say what to create and choose where each field comes from.</p>
        <div class="mt-2 flex flex-wrap items-end gap-3">
          <label><span class="label">Find in the list</span><input class="input !w-48" name="mfilter" [ngModel]="filter()" (ngModelChange)="filter.set($event)" placeholder="loan, stock, journal…" /></label>
          <label><span class="label">What should it create?</span>
            <select class="input !w-96" name="mtarget" [ngModel]="targetId()" (ngModelChange)="pickTarget($event)">
              <option value="">Choose</option>
              <optgroup label="Most used">@for (t of targets; track t.id) { <option [value]="'c:' + t.id">{{ t.label }}: {{ t.about }}</option> }</optgroup>
              @for (g of groups(); track g.name) { <optgroup [label]="g.name">@for (e of g.items; track e.path) { <option [value]="'p:' + e.path">{{ e.label }}</option> }</optgroup> }
            </select></label>
          @if (catalogSize()) { <span class="pb-2 text-xs text-slate-500">{{ catalogSize() }} places in all</span> }
        </div>
        @if (target() && !item()) { <p class="mt-2 text-amber-600">There is no sample yet, or it is not valid JSON. Fill in the sample box below first.</p> }
        @if (target() && item()) {
          <div class="mt-3 grid gap-3 md:grid-cols-2">
            @if (itemsPaths().length > 1) {
              <label><span class="label">The list of items is at</span>
                <select class="input" name="mlist" [ngModel]="itemsPath()" (ngModelChange)="pickList($event)">@for (p of itemsPaths(); track p) { <option [value]="p">{{ p || '(the sample itself)' }}</option> }</select></label>
            }
            <label><span class="label">What makes an item unique (so it is never made twice)</span>
              <select class="input" name="mkey" [ngModel]="keyPath()" (ngModelChange)="keyPath.set($event)"><option value="">Nothing: a repeat would make it twice</option>@for (p of paths(); track p) { <option [value]="p">{{ p }}</option> }</select></label>
          </div>
          <table class="mt-3 w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">In Akery</th><th class="p-2">Comes from</th><th class="p-2">If empty, use</th></tr></thead>
            <tbody>
              @for (f of fields(); track f.key) {
                <tr class="border-b border-slate-100 align-top dark:border-slate-800">
                  <td class="p-2">{{ f.label }}@if (f.required) { <span class="text-rose-600"> *</span> }@if (f.lookup) { <div class="text-xs text-slate-400">a {{ f.lookup.label }}, found by name or code</div> }</td>
                  <td class="p-2">
                    <select class="input !py-1" [name]="'m-' + f.key" [ngModel]="rows[f.key].sel" (ngModelChange)="rows[f.key].sel = $event; bump()">
                      <option value="none">Not sent</option>
                      @for (p of paths(); track p) { <option [value]="'f:' + p">{{ p }}</option> }
                      @if (f.lookup) { <optgroup [label]="'Find the ' + f.lookup.label + ' here by…'">@for (p of paths(); track p) { <option [value]="'l:' + p">{{ p }}</option> }</optgroup> }
                      @if (f.options?.length) { <optgroup label="Always this">@for (o of f.options; track o) { <option [value]="'o:' + o">{{ o }}</option> }</optgroup> }
                      <option value="text">Text I write (can use {{ '{{field}}' }})…</option>
                    </select>
                    @if (rows[f.key].sel === 'text') { <input class="input mt-1 !py-1" [name]="'mt-' + f.key" [(ngModel)]="rows[f.key].text" placeholder="for example {{ '{{firstName}} {{lastName}}' }}" (ngModelChange)="bump()" /> }
                  </td>
                  <td class="p-2"><input class="input !w-32 !py-1" [name]="'md-' + f.key" [(ngModel)]="rows[f.key].def" (ngModelChange)="bump()" /></td>
                </tr>
              }
            </tbody>
          </table>
          @for (l of lists(); track l.key) {
            <h3 class="mt-4 font-bold">{{ l.label }}@if (l.required) { <span class="text-rose-600"> *</span> }</h3>
            <label class="mt-1 block"><span class="label">They are in the list at</span>
              <select class="input !w-72" [name]="'ml-' + l.key" [ngModel]="listState[l.key].path" (ngModelChange)="pickItemList(l.key, $event)"><option value="">{{ l.required ? 'Choose' : 'None: leave them out' }}</option>@for (p of sourceLists(); track p) { <option [value]="p">{{ p }}</option> }</select></label>
            @if (listState[l.key].path) {
              <table class="mt-2 w-full text-left">
                <thead class="grid-head"><tr><th class="p-2">On each one</th><th class="p-2">Comes from</th><th class="p-2">If empty, use</th></tr></thead>
                <tbody>
                  @for (f of l.fields; track f.key) {
                    <tr class="border-b border-slate-100 dark:border-slate-800">
                      <td class="p-2">{{ f.label }}@if (f.required) { <span class="text-rose-600"> *</span> }@if (f.lookup) { <div class="text-xs text-slate-400">a {{ f.lookup.label }}, found by name or code</div> } @else if (isId(f)) { <div class="text-xs text-slate-400">needs the number of the record here</div> }</td>
                      <td class="p-2"><select class="input !py-1" [name]="'ll-' + l.key + f.key" [ngModel]="listState[l.key].rows[f.key].sel" (ngModelChange)="listState[l.key].rows[f.key].sel = $event; bump()">
                        <option value="none">Not sent</option>@for (p of itemListPaths(l.key); track p) { <option [value]="'f:' + p">{{ p }}</option> }
                        @if (f.lookup) { <optgroup [label]="'Find the ' + f.lookup.label + ' here by…'">@for (p of itemListPaths(l.key); track p) { <option [value]="'l:' + p">{{ p }}</option> }</optgroup> }
                        @if (f.options?.length) { <optgroup label="Always this">@for (o of f.options; track o) { <option [value]="'o:' + o">{{ o }}</option> }</optgroup> }</select></td>
                      <td class="p-2"><input class="input !w-32 !py-1" [name]="'ld-' + l.key + f.key" [(ngModel)]="listState[l.key].rows[f.key].def" (ngModelChange)="bump()" /></td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          }
          @if (invoice()) {
            <h3 class="mt-4 font-bold">The lines of each invoice</h3>
            <label class="mt-1 block"><span class="label">The lines are in the list at</span>
              <select class="input !w-72" name="mlines" [ngModel]="linesPath()" (ngModelChange)="pickLines($event)"><option value="">Choose</option>@for (p of sourceLists(); track p) { <option [value]="p">{{ p }}</option> }</select></label>
            @if (linesPath()) {
              <table class="mt-2 w-full text-left">
                <thead class="grid-head"><tr><th class="p-2">On each line</th><th class="p-2">Comes from</th><th class="p-2">If empty, use</th></tr></thead>
                <tbody>
                  @for (f of lineFields; track f.key) {
                    <tr class="border-b border-slate-100 dark:border-slate-800">
                      <td class="p-2">{{ f.label }}@if (f.required) { <span class="text-rose-600"> *</span> }</td>
                      <td class="p-2"><select class="input !py-1" [name]="'l-' + f.key" [ngModel]="lineRows[f.key].sel" (ngModelChange)="lineRows[f.key].sel = $event; bump()"><option value="none">Not sent</option>@for (p of linePaths(); track p) { <option [value]="'f:' + p">{{ p }}</option> }</select></td>
                      <td class="p-2"><input class="input !w-32 !py-1" [name]="'ld-' + f.key" [(ngModel)]="lineRows[f.key].def" (ngModelChange)="bump()" /></td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            <div class="mt-2 flex flex-wrap items-center gap-4">
              <label><span class="label">Tax on every line</span>
                <select class="input !w-56" name="mtax" [ngModel]="taxId()" (ngModelChange)="taxId.set($event)"><option [ngValue]="null">None</option>@for (t of taxes(); track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
              <label class="flex items-center gap-2 pt-5"><input type="checkbox" name="mpost" [ngModel]="post()" (ngModelChange)="post.set($event)" /> Post the invoice</label>
            </div>
          }
          @if (hasLookup()) { <p class="hint mt-2">A field marked <i>found by name or code</i> is looked up here: the one record whose code or name is exactly what the other system sent is used. If none or more than one matches, that item fails with the reason, so make sure those records exist first.</p> }
          <div class="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" class="btn" [disabled]="problems().length > 0" (click)="use()">Use this mapping</button>
            @if (problems().length) { <span class="text-sm text-amber-600">Still needed: {{ problems().join(', ') }}</span> }
          </div>
        }
      }
    </div>
  `,
})
export class ConnectorMapper {
  readonly sample = input('');
  readonly taxes = input<TaxOption[]>([]);
  readonly catalog = input<CatalogEntry[]>([]);
  readonly used = output<Record<string, unknown>>();
  readonly targets = TARGETS;
  readonly lineFields = LINE_FIELDS;
  readonly open = signal(false);
  readonly filter = signal('');
  readonly targetId = signal('');
  readonly itemsPath = signal('');
  readonly keyPath = signal('');
  readonly linesPath = signal('');
  readonly taxId = signal<number | null>(null);
  readonly post = signal(true);
  private readonly tick = signal(0);
  rows: Record<string, Row> = {};
  lineRows: Record<string, Row> = {};
  listState: Record<string, { path: string; rows: Record<string, Row> }> = {};

  readonly catalogSize = computed(() => this.catalog().length);
  readonly groups = computed(() => {
    const q = this.filter().trim().toLowerCase();
    const by = new Map<string, CatalogEntry[]>();
    for (const e of this.catalog()) {
      if (q && !(`${e.group} ${e.label} ${e.path}`.toLowerCase().includes(q))) continue;
      by.set(e.group, [...(by.get(e.group) ?? []), e]);
    }
    return [...by.entries()].map(([name, items]) => ({ name, items }));
  });
  /** The place chosen: one of the common four, or any place from the catalogue. */
  readonly target = computed<Target | null>(() => {
    const id = this.targetId();
    if (id.startsWith('c:')) return TARGETS.find(t => t.id === id.slice(2)) ?? null;
    if (id.startsWith('p:')) {
      const e = this.catalog().find(x => x.path === id.slice(2));
      return e ? fromCatalog(e) : null;
    }
    return null;
  });

  private readonly parsed = computed<unknown>(() => {
    try {
      return this.sample().trim() ? JSON.parse(this.sample()) : null;
    } catch {
      return null;
    }
  });
  private readonly found = computed(() => (this.parsed() === null ? null : find(this.parsed())));
  readonly itemsPaths = computed(() => this.found()?.itemsPaths ?? []);
  readonly item = computed<unknown>(() => {
    const f = this.found();
    if (!f) return null;
    const list = this.itemsPath() === f.itemsPath || !this.itemsPath() && !f.itemsPath ? null : this.at(this.parsed(), this.itemsPath());
    return Array.isArray(list) ? list[0] : f.item;
  });
  readonly paths = computed(() => fieldPaths(this.item()));
  readonly sourceLists = computed(() => listPaths(this.item()));
  readonly linePaths = computed(() => fieldPaths((this.at(this.item(), this.linesPath()) as unknown[] | undefined)?.[0]));
  readonly invoice = computed(() => !!this.target()?.invoice);
  readonly fields = computed<TargetField[]>(() => this.target()?.fields ?? []);
  readonly lists = computed(() => (this.target()?.invoice ? [] : this.target()?.lists ?? []));
  readonly hasLookup = computed(() => this.fields().some(f => f.lookup) || this.invoice());
  readonly problems = computed(() => {
    this.tick();
    return this.target() ? missing(this.plan()) : [];
  });

  constructor() {
    // a new sample means new fields to choose from, so the guesses are made again
    effect(() => {
      const f = this.found();
      this.sample();
      untracked(() => {
        this.itemsPath.set(f?.itemsPath ?? '');
        this.guess();
      });
    });
  }

  private at(obj: unknown, path: string): unknown {
    if (!path) return obj;
    return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
  }

  isId(f: TargetField): boolean {
    return /id$/i.test(f.key) && (f.kind === 'int' || f.kind === 'number');
  }

  itemListPaths(key: string): string[] {
    const p = this.listState[key]?.path;
    return p ? fieldPaths((this.at(this.item(), p) as unknown[] | undefined)?.[0]) : [];
  }

  bump(): void {
    this.tick.update(n => n + 1);
  }

  pickTarget(id: string): void {
    this.targetId.set(id);
    this.guess();
  }

  pickList(path: string): void {
    this.itemsPath.set(path);
    this.guess();
  }

  pickLines(path: string): void {
    this.linesPath.set(path);
    this.guessLines();
  }

  pickItemList(key: string, path: string): void {
    this.listState[key].path = path;
    this.guessItemList(key);
  }

  private row(c: Choice | undefined, f: TargetField): Row {
    const sel = c?.mode === 'field' ? 'f:' + c.path : c?.mode === 'lookup' ? 'l:' + c.path : 'none';
    return { sel, text: '', def: f.defaultValue ?? '' };
  }

  private guess(): void {
    const t = this.target();
    this.rows = {};
    this.listState = {};
    if (!t) return;
    const choices = guessChoices(t.fields, this.paths());
    for (const f of t.fields) this.rows[f.key] = this.row(choices[f.key], f);
    const id = this.paths().find(p => /(^|\.)(id|code|number|sku|ref|reference)$/i.test(p));
    this.keyPath.set(id ?? '');
    for (const l of this.lists()) {
      // the first list of items in the sample whose name looks like this one, else the first list
      const mine = this.sourceLists().find(p => p.split('.').pop()?.toLowerCase().replace(/[^a-z]/g, '') === l.key.toLowerCase());
      this.listState[l.key] = { path: mine ?? (l.required ? this.sourceLists()[0] ?? '' : ''), rows: {} };
      this.guessItemList(l.key);
    }
    this.linesPath.set(t.invoice ? (this.sourceLists()[0] ?? '') : '');
    this.guessLines();
    this.bump();
  }

  private guessItemList(key: string): void {
    const l = this.lists().find(x => x.key === key);
    if (!l) return;
    const choices = guessChoices(l.fields, this.itemListPaths(key));
    this.listState[key].rows = {};
    for (const f of l.fields) this.listState[key].rows[f.key] = this.row(choices[f.key], f);
    this.bump();
  }

  private guessLines(): void {
    this.lineRows = {};
    const choices = guessChoices(LINE_FIELDS, this.linePaths());
    for (const f of LINE_FIELDS) this.lineRows[f.key] = this.row(choices[f.key], f);
    this.bump();
  }

  private choices(rows: Record<string, Row>): { choices: Record<string, Choice>; defaults: Record<string, string> } {
    const choices: Record<string, Choice> = {}, defaults: Record<string, string> = {};
    for (const [k, r] of Object.entries(rows)) {
      choices[k] = r.sel.startsWith('f:') ? { mode: 'field', path: r.sel.slice(2) } : r.sel.startsWith('l:') ? { mode: 'lookup', path: r.sel.slice(2) }
        : r.sel.startsWith('o:') ? { mode: 'text', text: r.sel.slice(2) } : r.sel === 'text' ? { mode: 'text', text: r.text } : { mode: 'none' };
      defaults[k] = r.def.trim();
    }
    return { choices, defaults };
  }

  private plan(): Plan {
    const t = this.target()!;
    const main = this.choices(this.rows);
    const curated = this.targetId().startsWith('c:');
    const plan: Plan = { target: curated ? t.id : '', generic: curated ? undefined : t, itemsPath: this.itemsPath(), keyPath: this.keyPath(), choices: main.choices, defaults: main.defaults, post: this.post() };
    if (this.invoice()) {
      const l = this.choices(this.lineRows);
      plan.lines = { path: this.linesPath(), choices: l.choices, defaults: l.defaults, taxCodeId: this.taxId() };
    }
    if (this.lists().length) {
      plan.lists = {};
      for (const l of this.lists()) {
        const st = this.listState[l.key];
        if (st) plan.lists[l.key] = { path: st.path, ...this.choices(st.rows) };
      }
    }
    return plan;
  }

  use(): void {
    this.used.emit(buildSpec(this.plan()));
  }
}
