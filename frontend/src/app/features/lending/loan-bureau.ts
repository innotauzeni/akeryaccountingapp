import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, Input, OnChanges, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

/** Shown as the national ID is typed: what the lender's own books already say about that person, and the last credit bureau answer. */
@Component({
  selector: 'app-id-check',
  imports: [RouterLink],
  template: `
    @if (r(); as r) {
      <div class="mt-3 rounded-lg border px-3 py-2 text-sm" [class]="r.clear ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950' : 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950'">
        <div class="font-semibold">{{ r.clear ? 'Nothing stops lending to this ID in your own records' : 'Look before lending: this ID is already borrowing from you' }}</div>
        <ul class="mt-1 space-y-0.5">@for (n of r.notes; track $index) { <li [class.text-red-700]="n.level === 'BLOCK'" [class.dark:text-red-300]="n.level === 'BLOCK'">{{ n.text }}</li> }</ul>
        <div class="mt-1 text-slate-600 dark:text-slate-300">{{ r.bureauAdvice }}@if (r.bureauChecks.length) { ({{ r.bureauChecks[0].activeLoans }} active loan(s) elsewhere, arrears {{ r.bureauChecks[0].arrears }}) }</div>
        <div class="text-xs text-slate-500">Other lenders are found by a credit bureau check, below, once the client is saved.</div>
      </div>
    }
  `,
})
export class IdCheck implements OnChanges {
  private readonly http = inject(HttpClient);
  @Input() nationalId: string | null | undefined = '';
  @Input() clientId = 0;
  readonly r = signal<any>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;

  ngOnChanges(): void {
    if (this.timer) clearTimeout(this.timer);
    const id = (this.nationalId ?? '').trim();
    if (id.length < 5) { this.r.set(null); return; }
    this.timer = setTimeout(async () => {
      try {
        this.r.set(await firstValueFrom(this.http.get<any>(`/api/lending/id-check?nationalId=${encodeURIComponent(id)}` + (this.clientId ? `&clientId=${this.clientId}` : ''))));
      } catch { this.r.set(null); }
    }, 600);
  }
}

/** A client's credit bureau checks: ask a bureau over its web service, or record what its portal said. */
@Component({
  selector: 'app-bureau-checks',
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <section class="section">
      <h2>Credit bureau checks</h2>
      <p class="mb-2 text-sm text-slate-500">A person who already has a loan with another lender should not be given one. Check FCB, XDS, Ndasenda or any bureau you use before lending, and keep the answer here.</p>
      <div class="overflow-x-auto"><table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Date</th><th class="p-2">Bureau</th><th class="p-2 text-right">Loans elsewhere</th><th class="p-2 text-right">Owing</th><th class="p-2 text-right">In arrears</th><th class="p-2">Worst status</th><th class="p-2">Score</th><th class="p-2">Reference and notes</th><th class="p-2">By</th></tr></thead>
        <tbody>@for (c of rows(); track c.id) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ c.checkedOn }}</td><td class="p-2">{{ c.bureau }}<span class="ml-1 text-xs text-slate-400">{{ c.source === 'HTTP' ? 'asked' : 'recorded' }}</span></td>
          <td class="p-2 text-right" [class.text-red-600]="c.activeLoans > 0" [class.font-bold]="c.activeLoans > 0">{{ c.activeLoans }}</td><td class="p-2 text-right">{{ c.outstanding | number: '1.2-2' }}</td><td class="p-2 text-right" [class.text-red-600]="c.arrears > 0">{{ c.arrears | number: '1.2-2' }}</td>
          <td class="p-2">{{ c.worstStatus }}</td><td class="p-2">{{ c.score }}</td><td class="p-2">{{ c.reference }} {{ c.summary }}</td><td class="p-2">{{ c.checkedBy }}</td></tr>
          } @empty { <tr><td colspan="9" class="p-4 text-center text-slate-400">No bureau check yet.</td></tr> }</tbody></table></div>
      @if (session.can('LON.CLIENT.EDIT') && !nationalId) { <p class="mt-2 text-sm text-red-600">Record the national ID first: bureaus are asked by ID.</p> }
      @if (session.can('LON.CLIENT.EDIT') && nationalId) {
        <div class="mt-3 flex flex-wrap items-end gap-2">
          <label><span class="label">Bureau</span><select class="input !w-56" name="bureau" [(ngModel)]="bureauId">@for (b of bureaus(); track b.id) { <option [ngValue]="b.id">{{ b.name }}{{ b.kind === 'HTTP' ? ' (ask it now)' : ' (portal)' }}</option> }</select></label>
          @if (selected()?.kind === 'HTTP') { <button class="btn" [disabled]="busy()" (click)="ask()">Ask {{ selected()?.name }} now</button> }
        </div>
        @if (selected()?.kind === 'MANUAL') {
          <form class="mt-3 grid gap-3 sm:grid-cols-4" (ngSubmit)="record()">
            <div class="sm:col-span-4 text-sm text-slate-500">Look the client up on the bureau's own portal or report, and record what it says.</div>
            <label><span class="label">Loans with other lenders</span><input type="number" min="0" class="input" name="al" [(ngModel)]="m.activeLoans" required /></label>
            <label><span class="label">Total still owing</span><input type="number" step="any" min="0" class="input" name="ow" [(ngModel)]="m.outstanding" /></label>
            <label><span class="label">In arrears</span><input type="number" step="any" min="0" class="input" name="ar" [(ngModel)]="m.arrears" /></label>
            <label><span class="label">Worst status (Current, Default…)</span><input class="input" name="ws" [(ngModel)]="m.worstStatus" maxlength="60" /></label>
            <label><span class="label">Score</span><input type="number" min="0" class="input" name="sc" [(ngModel)]="m.score" /></label>
            <label><span class="label">Report reference</span><input class="input" name="rf" [(ngModel)]="m.reference" maxlength="80" /></label>
            <label class="sm:col-span-2"><span class="label">What it says</span><input class="input" name="sm" [(ngModel)]="m.summary" maxlength="1000" /></label>
            <div class="sm:col-span-4"><button class="btn-light" [disabled]="busy()">Record the check</button></div>
          </form>
        }
      }
    </section>
  `,
})
export class BureauChecks implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  @Input({ required: true }) clientId!: number;
  @Input() nationalId: string | null | undefined = '';
  readonly rows = signal<any[]>([]);
  readonly bureaus = signal<{ id: number; name: string; kind: string }[]>([]);
  readonly busy = signal(false);
  bureauId: number | null = null;
  m: any = { activeLoans: 0, outstanding: null, arrears: null, worstStatus: '', score: null, reference: '', summary: '' };

  async ngOnInit(): Promise<void> {
    try {
      this.bureaus.set(await firstValueFrom(this.http.get<any[]>('/api/lending/bureaus/options')));
      this.bureauId = this.bureaus()[0]?.id ?? null;
      await this.load();
    } catch (e) { this.toast.error(message(e)); }
  }

  selected(): { id: number; name: string; kind: string } | undefined {
    return this.bureaus().find(b => b.id === this.bureauId);
  }

  async load(): Promise<void> {
    this.rows.set(await firstValueFrom(this.http.get<any[]>(`/api/lending/clients/${this.clientId}/bureau-checks`)));
  }

  async ask(): Promise<void> {
    await this.act(async () => { await firstValueFrom(this.http.post(`/api/lending/clients/${this.clientId}/bureau-checks/run`, { bureauId: this.bureauId })); this.toast.success('The bureau answered'); });
  }

  async record(): Promise<void> {
    await this.act(async () => {
      const x = this.m;
      await firstValueFrom(this.http.post(`/api/lending/clients/${this.clientId}/bureau-checks`, { bureauId: this.bureauId, activeLoans: x.activeLoans ?? 0, outstanding: x.outstanding || 0, arrears: x.arrears || 0, worstStatus: x.worstStatus || null, score: x.score || null, reference: x.reference || null, summary: x.summary || null }));
      this.m = { activeLoans: 0, outstanding: null, arrears: null, worstStatus: '', score: null, reference: '', summary: '' };
      this.toast.success('Recorded');
    });
  }

  private async act(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try { await work(); await this.load(); } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }
}
