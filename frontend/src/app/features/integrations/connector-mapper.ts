import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { buildSpec, Choice, find, fieldPaths, guessChoices, LINE_FIELDS, listPaths, missing, Plan, TARGETS, TargetField } from './mapper-spec';

interface Row { sel: string; text: string; def: string }
export interface TaxOption { id: number; name: string }

/** Point-and-click mapping: choose what to create, then pick which field of the other system fills each of ours. It writes the definition. */
@Component({
  selector: 'app-connector-mapper',
  imports: [FormsModule],
  template: `
    <div class="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <button type="button" class="font-semibold" (click)="open.set(!open())">{{ open() ? '▾' : '▸' }} Map the fields by choosing, without writing JSON</button>
      @if (open()) {
        <p class="hint mt-1">Put a sample of the other system's data in the sample box (use <b>Get a sample from the source</b>, or paste one). Then say what to create and choose where each field comes from.</p>
        <label class="mt-2 block"><span class="label">What should it create?</span>
          <select class="input !w-96" name="mtarget" [ngModel]="targetId()" (ngModelChange)="pickTarget($event)">
            <option value="">Choose</option>@for (t of targets; track t.id) { <option [value]="t.id">{{ t.label }}: {{ t.about }}</option> }
          </select></label>
        @if (targetId() && !item()) { <p class="mt-2 text-amber-600">There is no sample yet, or it is not valid JSON. Fill in the sample box below first.</p> }
        @if (targetId() && item()) {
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
                  <td class="p-2">{{ f.label }}@if (f.required) { <span class="text-rose-600"> *</span> }</td>
                  <td class="p-2">
                    <select class="input !py-1" [name]="'m-' + f.key" [ngModel]="rows[f.key].sel" (ngModelChange)="rows[f.key].sel = $event; bump()">
                      <option value="none">Not sent</option>
                      @for (p of paths(); track p) { <option [value]="'f:' + p">{{ p }}</option> }
                      <option value="text">Text I write (can use {{ '{{field}}' }})…</option>
                    </select>
                    @if (rows[f.key].sel === 'text') { <input class="input mt-1 !py-1" [name]="'mt-' + f.key" [(ngModel)]="rows[f.key].text" placeholder="for example {{ '{{firstName}} {{lastName}}' }}" (ngModelChange)="bump()" /> }
                  </td>
                  <td class="p-2"><input class="input !w-32 !py-1" [name]="'md-' + f.key" [(ngModel)]="rows[f.key].def" (ngModelChange)="bump()" /></td>
                </tr>
              }
            </tbody>
          </table>
          @if (invoice()) {
            <h3 class="mt-4 font-bold">The lines of each invoice</h3>
            <label class="mt-1 block"><span class="label">The lines are in the list at</span>
              <select class="input !w-72" name="mlines" [ngModel]="linesPath()" (ngModelChange)="pickLines($event)"><option value="">Choose</option>@for (p of lists(); track p) { <option [value]="p">{{ p }}</option> }</select></label>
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
            <p class="hint">The customer must already exist here: it is found by the name or code you choose. Make the customers first with a customers connector.</p>
          }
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
  readonly used = output<Record<string, unknown>>();
  readonly targets = TARGETS;
  readonly lineFields = LINE_FIELDS;
  readonly open = signal(false);
  readonly targetId = signal('');
  readonly itemsPath = signal('');
  readonly keyPath = signal('');
  readonly linesPath = signal('');
  readonly taxId = signal<number | null>(null);
  readonly post = signal(true);
  private readonly tick = signal(0);
  rows: Record<string, Row> = {};
  lineRows: Record<string, Row> = {};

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
  readonly lists = computed(() => listPaths(this.item()));
  readonly linePaths = computed(() => fieldPaths((this.at(this.item(), this.linesPath()) as unknown[] | undefined)?.[0]));
  readonly invoice = computed(() => !!TARGETS.find(t => t.id === this.targetId())?.invoice);
  readonly fields = computed<TargetField[]>(() => TARGETS.find(t => t.id === this.targetId())?.fields ?? []);
  readonly problems = computed(() => {
    this.tick();
    return missing(this.plan());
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

  private row(c: Choice | undefined, f: TargetField): Row {
    return { sel: c?.mode === 'field' ? 'f:' + c.path : 'none', text: '', def: f.defaultValue ?? '' };
  }

  private guess(): void {
    const t = TARGETS.find(x => x.id === this.targetId());
    this.rows = {};
    if (!t) return;
    const choices = guessChoices(t.fields, this.paths());
    for (const f of t.fields) this.rows[f.key] = this.row(choices[f.key], f);
    const id = this.paths().find(p => /(^|\.)(id|code|number|sku|ref|reference)$/i.test(p));
    this.keyPath.set(id ?? '');
    this.linesPath.set(t.invoice ? (this.lists()[0] ?? '') : '');
    this.guessLines();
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
      choices[k] = r.sel.startsWith('f:') ? { mode: 'field', path: r.sel.slice(2) } : r.sel === 'text' ? { mode: 'text', text: r.text } : { mode: 'none' };
      defaults[k] = r.def.trim();
    }
    return { choices, defaults };
  }

  private plan(): Plan {
    const main = this.choices(this.rows);
    const plan: Plan = { target: this.targetId(), itemsPath: this.itemsPath(), keyPath: this.keyPath(), choices: main.choices, defaults: main.defaults, post: this.post() };
    if (this.invoice()) {
      const l = this.choices(this.lineRows);
      plan.lines = { path: this.linesPath(), choices: l.choices, defaults: l.defaults, taxCodeId: this.taxId() };
    }
    return plan;
  }

  use(): void {
    this.used.emit(buildSpec(this.plan()));
  }
}
