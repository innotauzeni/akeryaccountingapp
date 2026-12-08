import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { fileKind, mapCsv, parseMt940, parseOfx, parseQif, readCsv, StatementLine, Table } from './statement-parser';

interface Option { id: number; name: string }
interface Entry { id: number; date: string; number: string; description: string; amount: number }
interface Line { id: number; date: string; description: string; reference: string; amount: number; status: string; matched: string[]; suggestions: number[]; suggestedAccountId: number | null }
interface Sheet { currency: string; lines: Line[]; unmatched: Entry[] }

@Component({
  imports: [FormsModule, DatePipe, DecimalPipe, RouterLink, Icon],
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Bank statements</h1>
        <p class="text-slate-500">Import the statement, match it to your books, record what is missing, then reconcile.</p>
      </div>
      <a class="btn-light" routerLink="/cash/reconciliation" [queryParams]="{ account: accountId }">Reconciliation →</a>
    </div>

    <div class="card mb-4 flex flex-wrap items-end gap-3">
      <label class="min-w-64 flex-1"><span class="label">Bank or cash account</span>
        <select class="input" name="account" [(ngModel)]="accountId" (ngModelChange)="load()">
          <option [ngValue]="null">Choose account…</option>
          @for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
        </select></label>
      @if (accountId && canEdit) {
        <label class="btn cursor-pointer"><app-icon name="download" class="rotate-180" /> Import statement
          <input type="file" class="sr-only" accept=".csv,.txt,.ofx,.qfx,.qif,.sta,.mt940,.940" (change)="read($event)" /></label>
        <button class="btn-light" (click)="autoMatch()">Match again</button>
        <button class="btn-light" (click)="clear()">Remove unmatched</button>
      }
      <p class="w-full text-xs text-slate-400">Accepts CSV, OFX, QFX, QIF and MT940. Save an Excel statement as CSV first. Loading the same file twice adds nothing.</p>
    </div>

    @if (preview(); as lines) {
      <div class="card mb-4 space-y-3 !border-[var(--primary)]">
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="mr-auto text-lg font-bold">Check before importing: {{ fileName }}</h2>
          <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="monthFirst" (change)="parse()" /> Dates are month first (03/25/2026)</label>
        </div>
        @if (table; as t) {
          <div class="flex flex-wrap gap-2">
            @for (h of t.headings; track $index) {
              <label><span class="label">{{ h || 'Column ' + ($index + 1) }}</span>
                <select class="input !w-40" [attr.aria-label]="'Column ' + h" [(ngModel)]="t.roles[$index]" (change)="parse()">
                  <option value="">Not used</option><option value="date">Date</option><option value="description">Description</option><option value="reference">Reference</option>
                  <option value="amount">Amount (+ in, − out)</option><option value="in">Money in</option><option value="out">Money out</option>
                </select></label>
            }
          </div>
        }
        <p>
          <strong>{{ lines.length }}</strong> lines · in {{ total(lines, 1) | number: '1.2-2' }} · out {{ total(lines, -1) | number: '1.2-2' }}
          @if (skipped) { · <span class="text-amber-600">{{ skipped }} rows without a date or amount left out</span> }
        </p>
        <div class="max-h-64 overflow-auto">
          <table class="w-full text-left"><tbody class="tabular-nums">
            @for (l of lines.slice(0, 50); track $index) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1 pr-3 whitespace-nowrap">{{ l.date | date: 'dd MMM yyyy' }}</td><td class="pr-3">{{ l.description }}</td><td class="pr-3">{{ l.reference }}</td><td class="text-right">{{ l.amount | number: '1.2-2' }}</td></tr>
            }
          </tbody></table>
        </div>
        <div class="flex justify-end gap-2">
          <button class="btn-light" (click)="preview.set(null)">Cancel</button>
          <button class="btn" [disabled]="!lines.length || busy()" (click)="importLines()">Import {{ lines.length }} lines</button>
        </div>
      </div>
    }

    @if (sheet(); as s) {
      <div class="mb-3 flex flex-wrap gap-2">
        @for (t of tabs; track t[0]) { <button [class]="tab() === t[0] ? 'btn' : 'btn-light'" (click)="tab.set(t[0])">{{ t[1] }} ({{ count(t[0]) }})</button> }
        <span class="ml-auto self-center text-slate-500">Amounts in {{ s.currency }}</span>
      </div>
      <div class="card !p-0">
        @for (l of shown(); track l.id) {
          <div class="border-b border-slate-100 px-4 py-3 last:border-0 dark:border-slate-800">
            <div class="flex flex-wrap items-center gap-3">
              <span class="w-24 text-slate-500">{{ l.date | date: 'dd MMM yy' }}</span>
              <span class="min-w-48 flex-1"><span class="font-medium">{{ l.description }}</span><span class="block text-xs text-slate-400">{{ l.reference }}</span></span>
              <span class="w-32 text-right font-bold tabular-nums" [class.text-emerald-600]="l.amount > 0" [class.text-red-600]="l.amount < 0">{{ l.amount | number: '1.2-2' }}</span>
              <span class="flex min-w-56 justify-end gap-2">
                @if (l.status === 'MATCHED') {
                  <span class="badge badge-green">{{ l.matched.join(', ') }}</span>
                  @if (canEdit) { <button class="btn-light" (click)="act(l, 'unmatch')">Unmatch</button> }
                } @else if (l.status === 'IGNORED') {
                  <span class="badge">Ignored</span>
                  @if (canEdit) { <button class="btn-light" (click)="act(l, 'ignore')">Bring back</button> }
                } @else if (canEdit) {
                  <button class="btn-light" (click)="choose(l)">Match @if (l.suggestions.length) { <span class="badge badge-amber">{{ l.suggestions.length }}</span> }</button>
                  @if (canPost(l)) { <button class="btn-light" (click)="record(l)">Record</button> }
                  <button class="btn-light" (click)="act(l, 'ignore')">Ignore</button>
                }
              </span>
            </div>

            @if (matching() === l.id) {
              <div class="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <p class="mb-2 text-slate-500">Tick the entries in your books that make up this amount.</p>
                <div class="max-h-56 overflow-auto">
                  @for (e of choices(l); track e.id) {
                    <label class="flex cursor-pointer items-center gap-3 py-1">
                      <input type="checkbox" [checked]="ticked().has(e.id)" (change)="tick(e.id)" />
                      <span class="w-24 text-slate-500">{{ e.date | date: 'dd MMM yy' }}</span><span class="w-36">{{ e.number }}</span><span class="flex-1">{{ e.description }}</span>
                      @if (l.suggestions.includes(e.id)) { <span class="badge badge-amber">Likely</span> }
                      <span class="w-28 text-right tabular-nums">{{ e.amount | number: '1.2-2' }}</span>
                    </label>
                  } @empty { <p class="text-slate-400">No unmatched entries on this account. Use Record to enter it.</p> }
                </div>
                <div class="mt-2 flex items-center justify-end gap-3">
                  <span class="tabular-nums" [class.text-emerald-600]="gap(l) === 0">Difference {{ gap(l) | number: '1.2-2' }}</span>
                  <button class="btn-light" (click)="matching.set(null)">Cancel</button>
                  <button class="btn" [disabled]="!ticked().size || gap(l) !== 0" (click)="match(l)">Match</button>
                </div>
              </div>
            }

            @if (recording() === l.id) {
              <form class="mt-3 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-4 dark:border-slate-700" (ngSubmit)="post(l)">
                <label class="sm:col-span-2"><span class="label">{{ l.amount > 0 ? 'What was the money for? (income or other account)' : 'What was it spent on? (expense or other account)' }}</span>
                  <select class="input" name="contra" [(ngModel)]="entry.accountId" required>
                    <option [ngValue]="null">Choose account…</option>
                    @for (a of ledger(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                  </select>
                  @if (l.suggestedAccountId) { <span class="hint">Filled in from the last time a line like this was recorded</span> }</label>
                <label class="sm:col-span-2"><span class="label">Description</span><input class="input" name="description" [(ngModel)]="entry.description" required maxlength="250" /></label>
                <label><span class="label">Tax code</span>
                  <select class="input" name="tax" [(ngModel)]="entry.taxCodeId"><option [ngValue]="null">None</option>@for (t of taxes(); track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></label>
                <span class="text-xs text-slate-400 sm:col-span-2 sm:self-end">Customer and supplier money goes through Receipts and Payments, then match it here.</span>
                <span class="flex items-end justify-end gap-2"><button type="button" class="btn-light" (click)="recording.set(null)">Cancel</button>
                  <button class="btn" [disabled]="busy() || !entry.accountId">{{ l.amount > 0 ? 'Receive' : 'Spend' }} and match</button></span>
              </form>
            }
          </div>
        } @empty { <p class="py-12 text-center text-slate-400">{{ s.lines.length ? 'Nothing here' : 'Import a statement to begin' }}</p> }
      </div>
    }
  `,
})
export class BankStatements implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(Session);

  readonly canEdit = this.session.can('CSH.RECON.CREATE');
  readonly tabs: [string, string][] = [['OPEN', 'To do'], ['MATCHED', 'Matched'], ['IGNORED', 'Ignored']];
  readonly accounts = signal<Option[]>([]);
  readonly ledger = signal<Option[]>([]);
  readonly taxes = signal<Option[]>([]);
  readonly sheet = signal<Sheet | null>(null);
  readonly preview = signal<StatementLine[] | null>(null);
  readonly tab = signal('OPEN');
  readonly matching = signal<number | null>(null);
  readonly recording = signal<number | null>(null);
  readonly ticked = signal(new Set<number>());
  readonly busy = signal(false);
  readonly shown = computed(() => this.sheet()?.lines.filter(l => l.status === this.tab()) ?? []);

  accountId: number | null = Number(this.route.snapshot.queryParamMap.get('account')) || null;
  entry = { accountId: null as number | null, description: '', taxCodeId: null as number | null };
  table: Table | null = null;
  fileName = '';
  skipped = 0;
  monthFirst = false;
  private text = '';

  ngOnInit(): void {
    this.run(async () => {
      const o = await firstValueFrom(this.http.get<{ moneyAccounts: Option[]; accounts: Option[]; taxes: Option[] }>('/api/trade-options'));
      this.accounts.set(o.moneyAccounts);
      this.ledger.set(o.accounts);
      this.taxes.set(o.taxes);
    });
    this.load();
  }

  async load(): Promise<void> {
    this.matching.set(null);
    this.recording.set(null);
    if (!this.accountId) {
      this.sheet.set(null);
      return;
    }
    await this.run(async () => this.sheet.set(await firstValueFrom(this.http.get<Sheet>('/api/bank-statements', { params: { accountId: this.accountId! } }))));
  }

  async read(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      this.toast.error('The file is too large. Import a shorter period');
      return;
    }
    this.fileName = file.name;
    this.text = await file.text();
    this.table = fileKind(file.name, this.text) === 'csv' ? readCsv(this.text) : null;
    this.parse();
  }

  parse(): void {
    const kind = fileKind(this.fileName, this.text);
    let lines: StatementLine[];
    this.skipped = 0;
    if (this.table) {
      ({ lines, skipped: this.skipped } = mapCsv(this.table, this.monthFirst));
    } else {
      const all = kind === 'ofx' ? parseOfx(this.text) : kind === 'qif' ? parseQif(this.text, this.monthFirst) : parseMt940(this.text);
      lines = all.filter(l => l.date && l.amount);
      this.skipped = all.length - lines.length;
    }
    this.preview.set(lines);
  }

  total(lines: StatementLine[], sign: number): number {
    return lines.filter(l => Math.sign(l.amount) === sign).reduce((t, l) => t + Math.abs(l.amount), 0);
  }

  async importLines(): Promise<void> {
    const lines = this.preview()!;
    if (lines.length > 5000) {
      this.toast.error('Import at most 5,000 lines at a time');
      return;
    }
    await this.change(async () => {
      const r = await firstValueFrom(this.http.post<{ added: number; duplicates: number; matched: number }>('/api/bank-statements', { accountId: this.accountId, lines }));
      this.preview.set(null);
      this.toast.success(`${r.added} imported, ${r.matched} matched${r.duplicates ? `, ${r.duplicates} already there` : ''}`);
    });
  }

  autoMatch(): Promise<void> {
    return this.change(async () => {
      const r = await firstValueFrom(this.http.post<{ matched: number }>('/api/bank-statements/auto-match', {}, { params: { accountId: this.accountId! } }));
      this.toast.success(`${r.matched} matched`);
    });
  }

  async clear(): Promise<void> {
    if (!confirm('Remove every unmatched and ignored line of this account?')) return;
    await this.change(() => firstValueFrom(this.http.delete('/api/bank-statements', { params: { accountId: this.accountId! } })));
  }

  count(status: string): number {
    return this.sheet()?.lines.filter(l => l.status === status).length ?? 0;
  }

  act(l: Line, action: 'unmatch' | 'ignore'): Promise<void> {
    return this.change(() => firstValueFrom(this.http.post(`/api/bank-statements/${l.id}/${action}`, {})));
  }

  choose(l: Line): void {
    this.recording.set(null);
    this.matching.set(l.id);
    this.ticked.set(new Set(l.suggestions.slice(0, 1)));
  }

  /** Same direction as the statement line, likely ones first. */
  choices(l: Line): Entry[] {
    const likely = (e: Entry) => { const i = l.suggestions.indexOf(e.id); return i < 0 ? 99 : i; };
    return this.sheet()!.unmatched.filter(e => Math.sign(e.amount) === Math.sign(l.amount)).sort((a, b) => likely(a) - likely(b)).slice(0, 200);
  }

  tick(id: number): void {
    const next = new Set(this.ticked());
    if (!next.delete(id)) next.add(id);
    this.ticked.set(next);
  }

  gap(l: Line): number {
    const sum = this.sheet()!.unmatched.filter(e => this.ticked().has(e.id)).reduce((t, e) => t + Math.round(e.amount * 10000), 0);
    return (Math.round(l.amount * 10000) - sum) / 10000;
  }

  match(l: Line): Promise<void> {
    return this.change(() => firstValueFrom(this.http.post(`/api/bank-statements/${l.id}/match`, { journalLineIds: [...this.ticked()] })));
  }

  canPost(l: Line): boolean {
    return this.session.can(l.amount > 0 ? 'CSH.RECEIVE.CREATE' : 'CSH.SPEND.CREATE');
  }

  record(l: Line): void {
    if (!this.session.me()?.branchId) {
      this.toast.error('Choose a branch at the top right first: money is recorded in a branch');
      return;
    }
    this.matching.set(null);
    this.entry = { accountId: l.suggestedAccountId, description: l.description, taxCodeId: null };
    this.recording.set(l.id);
  }

  /** Records an ordinary money document, then matches the line to it. */
  post(l: Line): Promise<void> {
    return this.change(async () => {
      const amount = Math.abs(l.amount);
      const made = await firstValueFrom(this.http.post<{ id: number; number: string }>(`/api/cash/${l.amount > 0 ? 'receive' : 'spend'}`, {
        accountId: this.accountId, documentDate: l.date, currencyCode: this.sheet()!.currency, reference: l.reference.slice(0, 60),
        description: this.entry.description, lines: [{ accountId: this.entry.accountId, amount, taxCodeId: this.entry.taxCodeId }],
      }));
      await firstValueFrom(this.http.post(`/api/bank-statements/${l.id}/match`, { cashDocumentId: made.id }));
      this.toast.success(`${made.number} recorded and matched`);
    });
  }

  private async change(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    await this.run(work);
    this.busy.set(false);
    await this.load();
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
