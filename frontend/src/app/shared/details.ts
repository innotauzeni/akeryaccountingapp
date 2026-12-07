import { Component, computed, input, output } from '@angular/core';
import { Icon } from './icon';

export interface Details {
  title: string;
  subtitle?: string;
  fields: string[][];
  headings?: string[];
  rows?: string[][];
  blocks?: string[][]; // long text such as a stack trace
}

const STATUS = /^(status|result|active)$/i;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** An icon that hints at what a field holds, chosen from its label. */
function iconFor(label: string): string {
  const l = label.toLowerCase();
  const rules: [RegExp, string][] = [
    [/date|when|starts|ends|year|period|month|signed|joined|due|acquired/, 'calendar'],
    [/amount|total|price|cost|balance|rate|debit|credit|value|currency/, 'cash'],
    [/user|name|payee|by$|customer|supplier|contact/, 'user'],
    [/company|branch|organisation|department/, 'building'],
    [/email|phone|website/, 'mail'],
    [/ip|location|address|city|country/, 'globe'],
    [/device|browser|system/, 'monitor'],
    [/code|number|reference|id$/, 'hash'],
  ];
  return rules.find(([pattern]) => pattern.test(l))?.[1] ?? 'list';
}

/** 2026-09-01 reads better as 01 Sep 2026. */
function readable(value: string): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return day ? `${day[3]} ${MONTHS[Number(day[2]) - 1]} ${day[1]}` : value;
}

/** Read-only view of one record, used by any table. */
@Component({
  selector: 'app-details',
  imports: [Icon],
  host: { '(document:keydown.escape)': 'closed.emit()' },
  template: `
    <div class="modal-backdrop" (click)="closed.emit()">
      <div class="modal max-w-3xl" role="dialog" aria-modal="true" aria-label="Details" (click)="$event.stopPropagation()">
        <div class="modal-head">
          <span class="modal-icon"><app-icon [name]="headIcon()" class="!h-6 !w-6" /></span>
          <div class="mr-auto min-w-0">
            <p class="text-xs font-semibold tracking-wider text-white/70 uppercase">{{ data().subtitle ?? 'Details' }}</p>
            <h2 class="truncate text-xl font-bold">{{ data().title }}</h2>
          </div>
          @if (status(); as s) {
            <span class="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-700">
              <span class="h-2 w-2 rounded-full" [class]="dot(s)"></span>{{ s }}
            </span>
          }
          <button type="button" class="modal-close" aria-label="Close" (click)="closed.emit()"><app-icon name="x" class="!h-5 !w-5" /></button>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto bg-slate-50 px-6 py-5 dark:bg-slate-950/40">
          <dl class="grid gap-3 sm:grid-cols-2">
            @for (f of cards(); track $index) {
              <div class="flex min-w-0 items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <span class="flex shrink-0 rounded-lg bg-indigo-50 p-2 text-indigo-500 dark:bg-indigo-950"><app-icon [name]="f.icon" /></span>
                <div class="min-w-0">
                  <dt class="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{{ f.label }}</dt>
                  <dd class="mt-0.5 font-semibold break-words" [class.text-slate-300]="!f.value" [class.dark:text-slate-600]="!f.value">
                    {{ f.value || 'Not set' }}
                  </dd>
                </div>
              </div>
            }
          </dl>

          @for (b of data().blocks; track $index) {
            <div class="mt-4 overflow-hidden rounded-xl border border-slate-800">
              <div class="bg-slate-800 px-4 py-2 text-xs font-bold tracking-wide text-slate-300 uppercase">{{ b[0] }}</div>
              <pre class="max-h-72 overflow-auto bg-slate-900 p-4 text-xs break-words whitespace-pre-wrap text-slate-100">{{ b[1] }}</pre>
            </div>
          }

          @if (data().rows?.length) {
            <div class="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table class="w-full text-left">
                <thead class="grid-head text-xs uppercase"><tr>@for (h of data().headings; track h) { <th class="px-4 py-2.5">{{ h }}</th> }</tr></thead>
                <tbody>
                  @for (r of data().rows; track $index) {
                    <tr class="border-t border-slate-100 dark:border-slate-800">@for (v of r; track $index) { <td class="px-4 py-2.5">{{ v }}</td> }</tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>

        <div class="modal-foot">
          <button type="button" class="btn-light mr-auto" (click)="copy()"><app-icon name="copy" /> {{ copied ? 'Copied' : 'Copy' }}</button>
          <button type="button" class="btn min-w-28" (click)="closed.emit()">Close</button>
        </div>
      </div>
    </div>
  `,
})
export class DetailsPopup {
  readonly data = input.required<Details>();
  readonly closed = output<void>();
  copied = false;

  /** The status moves to the header; everything else becomes a card. */
  readonly status = computed(() => this.data().fields.find(f => STATUS.test(f[0]))?.[1] || null);
  readonly cards = computed(() => this.data().fields
    .filter(f => !(STATUS.test(f[0]) && f[1]))
    .map(f => ({ label: f[0], value: readable(f[1] ?? ''), icon: iconFor(f[0]) })));
  readonly headIcon = computed(() => iconFor(`${this.data().subtitle ?? this.data().title}`));

  dot(status: string): string {
    return /inactive|closed|cancel|fail|refus|reject|revers|block|delete|new$/i.test(status) ? 'bg-rose-500'
      : /pending|draft|investigat|submit/i.test(status) ? 'bg-amber-500' : 'bg-emerald-500';
  }

  copy(): void {
    const text = [this.data().title, ...this.data().fields.map(f => `${f[0]}: ${f[1]}`),
      ...(this.data().blocks ?? []).map(b => `${b[0]}:\n${b[1]}`)].join('\n');
    navigator.clipboard?.writeText(text).then(() => (this.copied = true), () => undefined);
  }
}
