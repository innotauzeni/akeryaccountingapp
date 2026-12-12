import { DecimalPipe } from '@angular/common';
import { Component, input } from '@angular/core';

export interface WorkStep { title: string; formula: string; working: string; result: string }
export interface WorkRow { no: number; due: string; principal: number; interest: number; payment: number; balance: number }
export interface Effective { perRepayment?: number; nominalYear?: number; effectiveYear?: number }
export interface Compare { method: string; firstInstalment: number; lastInstalment: number; totalInterest: number; totalRepayable: number; effective: Effective }

/** Shows how a loan was worked out: each formula with the loan's own numbers, the two methods side by side, the schedule and the rules. */
@Component({
  selector: 'app-loan-workings',
  imports: [DecimalPipe],
  template: `
    <section class="section">
      <h2>How it is worked out</h2>
      <ol class="space-y-3">
        @for (s of workings(); track s.title) {
          <li class="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div class="font-semibold">{{ s.title }}</div>
            <div class="mt-1 text-sm text-slate-600 dark:text-slate-300">Formula: <span class="font-mono">{{ s.formula }}</span></div>
            <div class="mt-1 text-sm">With these numbers: <span class="font-mono">{{ s.working }}</span></div>
            <div class="mt-1 text-sm font-semibold">= {{ s.result }}</div>
          </li>
        }
      </ol>
    </section>

    @if (comparison().length) {
      <section class="section overflow-x-auto">
        <h2>The same loan under flat and under reducing balance</h2>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Method</th><th class="p-2 text-right">First instalment</th><th class="p-2 text-right">Last instalment</th><th class="p-2 text-right">Total interest</th><th class="p-2 text-right">Total repayable</th><th class="p-2 text-right">True cost a year</th></tr></thead>
          <tbody>
            @for (c of comparison(); track c.method) {
              <tr class="border-b border-slate-100 dark:border-slate-800" [class.font-semibold]="c.method === method()">
                <td class="p-2">{{ c.method === 'FLAT' ? 'Flat' : 'Reducing balance' }} @if (c.method === method()) { <span class="badge badge-green">used</span> }</td>
                <td class="p-2 text-right tabular-nums">{{ c.firstInstalment | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ c.lastInstalment | number: '1.2-2' }}</td>
                <td class="p-2 text-right tabular-nums">{{ c.totalInterest | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ c.totalRepayable | number: '1.2-2' }}</td>
                <td class="p-2 text-right tabular-nums">{{ c.effective.effectiveYear ?? '' }}{{ c.effective.effectiveYear === undefined ? '' : '%' }}</td>
              </tr>
            }
          </tbody>
        </table>
        <p class="hint">Flat charges interest on the whole loan for the whole time, even as it is paid down, so the same quoted rate costs more than on a reducing balance. The <b>true cost a year</b> is the rate that makes the instalments worth exactly the money paid out, so the two methods can be compared fairly.</p>
      </section>
    }

    @if (schedule().length) {
      <section class="section overflow-x-auto">
        <h2>The schedule</h2>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">No.</th><th class="p-2">Due</th><th class="p-2 text-right">Principal</th><th class="p-2 text-right">Interest</th><th class="p-2 text-right">Instalment</th><th class="p-2 text-right">Balance after</th></tr></thead>
          <tbody>
            @for (r of schedule(); track r.no) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ r.no }}</td><td class="p-2">{{ r.due }}</td><td class="p-2 text-right tabular-nums">{{ r.principal | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ r.interest | number: '1.2-2' }}</td>
                <td class="p-2 text-right font-semibold tabular-nums">{{ r.payment | number: '1.2-2' }}</td><td class="p-2 text-right tabular-nums">{{ r.balance | number: '1.2-2' }}</td></tr>
            }
          </tbody>
        </table>
      </section>
    }

    @if (rules().length) {
      <section class="section">
        <h2>Other rules that apply</h2>
        <ul class="space-y-2 text-sm">
          @for (s of rules(); track s.title) {
            <li><b>{{ s.title }}:</b> <span class="font-mono">{{ s.formula }}</span>@if (s.working) { <div class="text-slate-500">{{ s.working }}</div> }</li>
          }
        </ul>
      </section>
    }
  `,
})
export class LoanWorkings {
  readonly workings = input<WorkStep[]>([]);
  readonly rules = input<WorkStep[]>([]);
  readonly comparison = input<Compare[]>([]);
  readonly schedule = input<WorkRow[]>([]);
  readonly method = input('');
}
