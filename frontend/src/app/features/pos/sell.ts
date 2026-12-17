import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, HostListener, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { money, Sheet, SheetData } from '../inventory/sheet';
import { receipt, Till } from './receipt';

interface Product { id: number; code: string; name: string; barcode: string | null; price: number; trackStock: boolean; taxRate: number; quantity: number | null; category: string | null; hsCode: string | null }
interface Line { product: Product; quantity: number; unitPrice: number; discount: number }
interface Method { name: string; currency: string | null; kind?: string; needsReference?: boolean | number; givesChange?: boolean | number }
interface Offer { productId: number; name: string; saved: number; discountPercent: number }
interface Shopper { name: string; creditLimit: number; owing: number; points: number | null; cardNo?: string; pointsWorth?: number; canRedeem?: boolean }
interface Summary { cash: { currency: string; opening: number; expected: number }[]; methods: { method: string; currency: string; amount: number }[]; sales: { id: number; number: string; currency: string; total: number; voided: boolean; createdAt: string; fiscalised: number | boolean }[] }

interface Queued { ref: string; tillId: number; label: string; at: string; body: any; error?: string }
interface Held { id: number; label: string; cart: string; createdBy: string }
interface FoundSale { id: number; number: string; currency: string; total: number; voided: boolean; createdAt: string; returned: number }
interface Returnable { sale: { id: number; number: string; currency: string; total: number }; lines: { productId: number; description: string; sold: number; returned: number; remaining: number }[]; methods: string[] }

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The selling screen: pick or scan, take the money, print the slip. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink, Icon, Sheet],
  template: `
    @if (!till()) {
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Point of sale</h1><p class="text-slate-500">Choose a till</p></div>
        @if (session.can('POS.TILL.VIEW')) { <a class="btn-light" routerLink="/pos/tills">Tills & cash-up</a> }</div>
      @if (!session.me()?.branchId) { <p class="card py-10 text-center text-slate-500">Choose a branch at the top right: a till sells from one branch.</p> }
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        @for (t of tills(); track t.id) {
          <button class="card cursor-pointer text-left transition hover:shadow-lg" (click)="choose(t)">
            <div class="text-lg font-bold">{{ t.name }}</div>
            <span class="badge" [class]="t.shiftId ? 'badge-green' : ''">{{ t.shiftId ? 'Open · ' + t.openedBy : 'Closed' }}</span>
          </button>
        } @empty { @if (session.me()?.branchId) { <p class="card col-span-full py-10 text-center text-slate-500">No till in this branch yet. Add one under Tills & Cash-up.</p> } }
      </div>
    } @else if (!till()!.shiftId) {
      <form class="card mx-auto max-w-md space-y-3" (ngSubmit)="open()">
        <h2 class="text-lg font-bold">Open {{ till()!.name }}</h2>
        <label class="block"><span class="label">{{ base() }} already in the drawer (float)</span><input type="number" step="any" min="0" class="input" name="float" [(ngModel)]="openingFloat" required autofocus /></label>
        @for (c of till()!.otherCash; track c.currencyCode) {
          <label class="block"><span class="label">{{ c.currencyCode }} already in the drawer</span><input type="number" step="any" min="0" class="input" [name]="'float' + c.currencyCode" [attr.name]="'float' + c.currencyCode" [(ngModel)]="floats[c.currencyCode]" /></label>
        }
        <div class="flex justify-end gap-2"><button type="button" class="btn-light" (click)="till.set(null)">Back</button><button class="btn">Open till</button></div>
      </form>
    } @else {
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <button class="btn-light" (click)="till.set(null)">← Tills</button>
        <strong class="text-lg">{{ till()!.name }}</strong>
        <span class="badge mr-auto" [class]="fiscalDevice() ? 'badge-green' : ''">{{ fiscalDevice() ? 'Fiscalising with ZIMRA' : 'Not fiscalising' }}</span>
        <button class="btn-light" (click)="park()" [disabled]="!cart().length" title="Keep this sale aside (F8)">Park</button>
        <button class="btn-light" (click)="openHolds()">Parked ({{ holds().length }})</button>
        @if (session.can('POS.SALE.REVERSE')) { <button class="btn-light" (click)="openReturns()">Returns</button> }
        <button class="btn-light" (click)="openVoucher()">Sell voucher</button>
        <button class="btn-light" (click)="openCash()">Cash in/out</button>
        <button class="btn-light" (click)="showShift()">Sales & cash-up</button>
      </div>
      @if (offline() || queue().length) {
        <div class="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900" role="status">
          <div class="flex flex-wrap items-center gap-2">
            <strong>{{ offline() ? 'No connection.' : '' }} {{ queue().length }} sale{{ queue().length === 1 ? '' : 's' }} waiting to be sent.</strong>
            <span class="mr-auto text-sm">They are kept on this computer and sent by themselves when the connection is back.</span>
            <button class="btn-light" (click)="flush()" [disabled]="flushing()">{{ flushing() ? 'Sending…' : 'Send now' }}</button>
          </div>
          @for (q of queue(); track q.ref) {
            <div class="mt-1 flex items-center gap-2 text-sm"><span>{{ q.at }} · {{ q.label }}</span>
              @if (q.error) { <span class="text-red-700">{{ q.error }}</span><button class="btn-light !py-0.5" (click)="discard(q.ref)">Discard</button> }</div>
          }
        </div>
      }
      <div class="grid items-start gap-4 lg:grid-cols-[1fr_26rem]">
        <div>
          <input #search class="input !py-3 text-lg" placeholder="Scan a barcode or type a name or code, then Enter" aria-label="Find a product" [ngModel]="query()" (ngModelChange)="query.set($event)" (keydown.enter)="enter()" />
          <div class="mt-3 grid max-h-[65vh] gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
            @for (p of found(); track p.id) {
              <button class="card cursor-pointer !p-3 text-left transition hover:border-[var(--primary)] hover:shadow-md" (click)="add(p)">
                <div class="font-semibold">{{ p.name }}</div>
                <div class="text-xs text-slate-400">{{ p.code }}@if (p.trackStock) { · <span [class.text-red-600]="(p.quantity ?? 0) <= 0">{{ p.quantity ?? 0 | number }} in stock</span> }</div>
                <div class="mt-1 text-lg font-bold tabular-nums">{{ priceOf(p) | number: '1.2-2' }}</div>
                @if (needsHsCode() && !p.hsCode) { <span class="badge badge-red">No HS code: cannot be fiscalised</span> }
              </button>
            } @empty { <p class="col-span-full py-8 text-center text-slate-400">No product matches</p> }
          </div>
        </div>

        <div class="card !p-0">
          @if (currencies().length > 1) {
            <div class="flex gap-1 border-b border-slate-200 p-2 dark:border-slate-700" role="group" aria-label="Sale currency">
              @for (c of currencies(); track c.code) { <button class="flex-1" [class]="currency() === c.code ? 'btn' : 'btn-light'" [attr.aria-pressed]="currency() === c.code" (click)="useCurrency(c.code)">{{ c.code }}</button> }
            </div>
          }
          <div class="max-h-[38vh] overflow-y-auto">
            @for (l of cart(); track l.product.id) {
              <div class="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                <div class="flex items-center gap-2">
                  <div class="mr-auto min-w-0 truncate font-medium">{{ l.product.name }}</div>
                  <div class="font-semibold tabular-nums">{{ gross(l) | number: '1.2-2' }}</div>
                  <button class="btn-icon !p-1 !text-red-600" aria-label="Remove" (click)="remove(l)">×</button>
                </div>
                @if (offers()[l.product.id]; as o) { <div class="text-xs font-medium text-emerald-700">{{ o.name }}: saves {{ o.saved | number: '1.2-2' }}</div> }
                <div class="mt-1 flex items-center gap-1 text-xs text-slate-500">
                  <button class="btn-light !px-2.5 !py-1" aria-label="One less" (click)="change(l, 'quantity', l.quantity - 1)">−</button>
                  <input type="number" step="any" min="0" class="input !w-16 !px-1 !py-1 text-center" aria-label="Quantity" [ngModel]="l.quantity" (ngModelChange)="change(l, 'quantity', $event)" />
                  <button class="btn-light !px-2.5 !py-1" aria-label="One more" (click)="change(l, 'quantity', l.quantity + 1)">+</button>
                  <span class="ml-2">&#64;</span>
                  @if (mayPrice) {
                    <input type="number" step="any" min="0" class="input !w-20 !px-1 !py-1 text-right" aria-label="Price" [ngModel]="l.unitPrice" (ngModelChange)="change(l, 'unitPrice', $event)" />
                    <span class="ml-2">less</span><input type="number" step="any" min="0" max="100" class="input !w-14 !px-1 !py-1 text-right" aria-label="Discount percent" [ngModel]="l.discount" (ngModelChange)="change(l, 'discount', $event)" />%
                  } @else { <span>{{ l.unitPrice | number: '1.2-2' }} each</span> }
                </div>
              </div>
            } @empty { <p class="px-3 py-10 text-center text-slate-400">The sale is empty</p> }
          </div>
          <div class="space-y-2 border-t-2 border-slate-200 p-3 dark:border-slate-700">
            <div class="flex justify-between text-slate-500"><span>Tax {{ till()!.pricesIncludeTax ? '(included)' : '' }}</span><span class="tabular-nums">{{ totals().tax | number: '1.2-2' }}</span></div>
            <div class="flex justify-between text-3xl font-bold"><span>{{ currency() }}</span><span class="tabular-nums">{{ totals().total | number: '1.2-2' }}</span></div>
            <div class="flex gap-2"><input class="input" name="coupon" [(ngModel)]="coupon" (change)="requote()" placeholder="Coupon code" aria-label="Coupon code" maxlength="30" />
              <button type="button" class="btn-light whitespace-nowrap" (click)="openJoin()">New card</button></div>
            <label class="block"><span class="label">Customer (or scan their loyalty card)</span><select class="input" name="customer" [ngModel]="customerId" (ngModelChange)="chooseCustomer($event)"><option [ngValue]="null">Walk-in</option>@for (c of customers(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            @if (shopper(); as sh) {
              <p class="text-xs text-slate-500">@if (sh.points !== null) { Card {{ sh.cardNo }}: {{ sh.points | number: '1.0-2' }} points, worth {{ sh.pointsWorth | number: '1.2-2' }}. } @if (sh.creditLimit > 0) { Owes {{ sh.owing | number: '1.2-2' }} of {{ sh.creditLimit | number: '1.2-2' }}. }</p>
            }
            @for (m of tenders(); track m) {
              <div class="flex items-center gap-2"><span class="w-28">{{ m }}</span>
                <input type="number" step="any" min="0" class="input text-right" [attr.aria-label]="m + ' received'" [ngModel]="paid()[m] ?? null" (ngModelChange)="pay(m, $event)" />
                <button class="btn-light !px-2" (click)="exact(m)">Exact</button></div>
              @if (needsRef(m) && (paid()[m] ?? 0) > 0) { <input class="input" [attr.name]="'ref' + m" [name]="'ref' + m" [(ngModel)]="references[m]" [placeholder]="m === 'Gift voucher' ? 'Voucher number (GV-…)' : m + ' slip or transaction reference'" [attr.aria-label]="m + ' reference'" maxlength="60" /> }
            }
            <div class="flex justify-between text-lg font-semibold" [class.text-red-600]="balance() < 0" [class.text-emerald-600]="balance() >= 0">
              <span>{{ balance() < 0 ? 'Still due' : 'Change' }}</span><span class="tabular-nums">{{ abs(balance()) | number: '1.2-2' }}</span></div>
            @if (balance() > 0) {
              <details class="rounded-lg border border-slate-200 p-2 dark:border-slate-700" [open]="changeOpen" (toggle)="changeOpen = $any($event.target).open">
                <summary class="cursor-pointer text-sm font-medium">No small change? Give it another way</summary>
                <div class="mt-2 space-y-2">
                  @for (m of changeMethods(); track m) {
                    <div class="flex items-center gap-2"><span class="w-28 text-sm">{{ m }}</span>
                      <input type="number" step="any" min="0" class="input text-right" [attr.aria-label]="'Change as ' + m" [attr.name]="'chg' + m" [name]="'chg' + m" [(ngModel)]="changeAs[m]" />
                      <button type="button" class="btn-light !px-2" (click)="allChange(m)">All</button></div>
                    @if (changeRef(m) && changeAs[m]) { <input class="input" [attr.aria-label]="m + ' number for the change'" [attr.name]="'chgref' + m" [name]="'chgref' + m" [(ngModel)]="changeRefs[m]" placeholder="Phone number or reference" maxlength="60" /> }
                  } @empty { <p class="text-xs text-slate-500">Tick “may give change this way” on a payment method.</p> }
                  <p class="text-sm font-semibold">Cash to hand back: {{ cashChange() | number: '1.2-2' }}</p>
                </div>
              </details>
            }
            <button class="btn w-full !py-3 text-lg" [disabled]="!cart().length || balance() < 0 || busy()" (click)="complete()">{{ busy() ? 'Working…' : 'Complete sale' }}</button>
          </div>
        </div>
      </div>

      @if (shift(); as s) {
        <div class="modal-backdrop">
          <div class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="Sales and cash-up">
            <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ till()!.name }}: this shift</h2><button class="modal-close" aria-label="Close" (click)="shift.set(null)"><app-icon name="x" class="!h-5 !w-5" /></button></div>
            <div class="space-y-4 overflow-y-auto px-6 py-5">
              <div class="grid gap-2 sm:grid-cols-3">
                @for (m of s.methods; track m.method + m.currency) { <div class="card"><div class="text-slate-500">{{ m.method }} sales, {{ m.currency }}</div><div class="text-xl font-bold">{{ m.amount | number: '1.2-2' }}</div></div> }
                @for (d of s.cash; track d.currency) {
                  <div class="card !border-[var(--primary)]"><div class="text-slate-500">{{ d.currency }} drawer should hold</div><div class="text-xl font-bold">{{ d.expected | number: '1.2-2' }}</div><div class="text-xs text-slate-400">float {{ d.opening | number: '1.2-2' }}</div></div>
                }
              </div>
              <table class="w-full text-left">
                <tbody>
                  @for (x of s.sales; track x.id) {
                    <tr class="border-b border-slate-100 dark:border-slate-800" [class.line-through]="x.voided">
                      <td class="py-1.5">{{ x.number }}</td><td class="py-1.5 text-right tabular-nums">{{ x.currency }} {{ x.total | number: '1.2-2' }}</td>
                      <td class="py-1.5 text-right whitespace-nowrap">
                        <button class="btn-light !py-1" (click)="slip(x.id)">Slip</button>
                        @if (!x.voided && !x.fiscalised) {
                          @if (fiscalDevice()) { <button class="btn-light !py-1" (click)="retryFiscal(x.id)">Fiscalise</button> }
                          @if (session.can('POS.SALE.REVERSE')) { <button class="btn-light !py-1 !text-red-600" (click)="voidSale(x.id)">Void</button> }
                        }
                      </td>
                    </tr>
                  } @empty { <tr><td class="py-3 text-slate-400">No sales yet</td></tr> }
                </tbody>
              </table>
              <form class="flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700" (ngSubmit)="closeShift()">
                <label><span class="label">{{ base() }} counted</span><input type="number" step="any" min="0" class="input !w-32" name="counted" [(ngModel)]="counted" required /></label>
                @for (d of s.cash.slice(1); track d.currency) {
                  <label><span class="label">{{ d.currency }} counted</span><input type="number" step="any" min="0" class="input !w-32" [name]="'counted' + d.currency" [attr.name]="'counted' + d.currency" [(ngModel)]="countedOther[d.currency]" required /></label>
                }
                <label class="flex-1"><span class="label">Note</span><input class="input" name="note" [(ngModel)]="note" maxlength="250" /></label>
                <button type="button" class="btn-light" (click)="printReport()">Print X report</button>
                <button class="btn" [disabled]="counted === null">Cash up and close</button>
              </form>
            </div>
          </div>
        </div>
      }
    }
    @if (panel(); as p) {
      <div class="modal-backdrop">
        <div class="modal max-w-2xl" role="dialog" aria-modal="true" [attr.aria-label]="p">
          <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ p === 'holds' ? 'Parked sales' : p === 'returns' ? 'Take goods back' : p === 'voucher' ? 'Sell a gift voucher' : p === 'join' ? 'New loyalty card' : 'Cash in and out of the drawer' }}</h2>
            <button class="modal-close" aria-label="Close" (click)="panel.set(null)"><app-icon name="x" class="!h-5 !w-5" /></button></div>
          <div class="space-y-3 overflow-y-auto px-6 py-5">
            @if (p === 'holds') {
              @for (h of holds(); track h.id) {
                <div class="flex items-center gap-2 border-b border-slate-100 py-2 dark:border-slate-800">
                  <div class="mr-auto"><strong>{{ h.label }}</strong><div class="text-xs text-slate-500">{{ heldCount(h) }} item(s) · by {{ h.createdBy }}</div></div>
                  <button class="btn" (click)="recall(h)">Recall</button>
                  <button class="btn-light !text-red-600" (click)="dropHold(h)">Delete</button>
                </div>
              } @empty { <p class="py-6 text-center text-slate-400">Nothing is parked. Use Park to keep a sale aside while a customer fetches something.</p> }
            }
            @if (p === 'returns') {
              @if (!returnable()) {
                <input class="input" placeholder="Slip number, for example INV/HO/2026/00012 (leave empty for the latest sales)" aria-label="Find a sale" name="findsale" [(ngModel)]="findText" (keydown.enter)="findSales()" />
                <button class="btn-light" (click)="findSales()">Find</button>
                @for (x of foundSales(); track x.id) {
                  <div class="flex items-center gap-2 border-b border-slate-100 py-2 dark:border-slate-800" [class.opacity-50]="x.voided">
                    <div class="mr-auto"><strong>{{ x.number }}</strong> <span class="text-slate-500">{{ x.createdAt }} · {{ x.createdBy ?? '' }}</span>
                      @if (x.returned) { <div class="text-xs text-amber-700">{{ x.returned | number: '1.2-2' }} already returned</div> }</div>
                    <span class="tabular-nums">{{ x.currency }} {{ x.total | number: '1.2-2' }}</span>
                    <button class="btn-light" [disabled]="x.voided" (click)="pickSale(x)">{{ x.voided ? 'Voided' : 'Return' }}</button>
                  </div>
                }
              } @else {
                <div class="font-semibold">{{ returnable()!.sale.number }} · {{ returnable()!.sale.currency }} {{ returnable()!.sale.total | number: '1.2-2' }}</div>
                @for (l of returnable()!.lines; track l.productId) {
                  <div class="flex items-center gap-2 border-b border-slate-100 py-1.5 dark:border-slate-800">
                    <div class="mr-auto">{{ l.description }}<div class="text-xs text-slate-500">sold {{ l.sold }}, back {{ l.returned }}</div></div>
                    <input type="number" step="any" min="0" [max]="l.remaining" class="input !w-24 text-right" [attr.aria-label]="'Quantity of ' + l.description + ' coming back'" [attr.name]="'ret' + l.productId" [(ngModel)]="retQty[l.productId]" [disabled]="l.remaining <= 0" />
                    <span class="w-16 text-xs text-slate-500">max {{ l.remaining }}</span>
                  </div>
                }
                <label class="block"><span class="label">Pay the customer back with</span>
                  <select class="input" name="retmethod" [(ngModel)]="retMethod"><option>Cash</option><option>Gift voucher</option><option>On account</option>@for (m of returnable()!.methods; track m) { @if (m !== 'Cash') { <option>{{ m }}</option> } }</select></label>
                <label class="block"><span class="label">Why is it coming back?</span><input class="input" name="retreason" [(ngModel)]="retReason" maxlength="160" placeholder="Damaged, wrong size, changed mind…" /></label>
                <div class="flex justify-end gap-2"><button class="btn-light" (click)="returnable.set(null)">Back</button>
                  <button class="btn" [disabled]="!retReason.trim() || !returnItems().length" (click)="giveBack()">Give back the money</button></div>
              }
            }
            @if (p === 'voucher') {
              @if (issued(); as v) {
                <div class="text-center"><p class="text-slate-500">Write this number on the voucher</p><p class="font-mono text-3xl font-bold">{{ v.code }}</p><p>{{ base() }} {{ v.amount | number: '1.2-2' }}, valid to {{ v.expiresOn }}</p></div>
              } @else {
                <label class="block"><span class="label">Value ({{ base() }})</span><input type="number" step="any" min="0" class="input" name="voucheramount" [(ngModel)]="voucherAmount" /></label>
                <label class="block"><span class="label">Paid with</span><select class="input" name="vouchermethod" [(ngModel)]="voucherMethod"><option>Cash</option>@for (m of methods(); track m.name) { @if (m.name !== 'Cash') { <option>{{ m.name }}</option> } }</select></label>
                @if (voucherMethod !== 'Cash') { <label class="block"><span class="label">Slip or transaction reference</span><input class="input" name="voucherref" [(ngModel)]="voucherReference" maxlength="60" /></label> }
                <div class="flex justify-end"><button class="btn" [disabled]="!voucherAmount" (click)="sellVoucher()">Take the money and make the voucher</button></div>
              }
            }
            @if (p === 'join') {
              <label class="block"><span class="label">An existing customer</span><select class="input" name="joincustomer" [(ngModel)]="join.customerId"><option [ngValue]="null">No, a new one</option>@for (c of customers(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
              @if (!join.customerId) {
                <label class="block"><span class="label">Name</span><input class="input" name="joinname" [(ngModel)]="join.name" maxlength="150" /></label>
                <label class="block"><span class="label">Phone</span><input class="input" name="joinphone" [(ngModel)]="join.phone" maxlength="40" /></label>
              }
              <label class="block"><span class="label">Card number (scan the card)</span><input class="input" name="joincard" [(ngModel)]="join.cardNo" maxlength="30" /></label>
              <div class="flex justify-end"><button class="btn" [disabled]="!join.cardNo.trim() || (!join.customerId && !join.name.trim())" (click)="saveJoin()">Give the card</button></div>
            }
            @if (p === 'cash') {
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="block"><span class="label">What is happening?</span>
                  <select class="input" name="cashkind" [(ngModel)]="cashKind"><option value="PAID_OUT">Paid out of the drawer (expense)</option><option value="DROP">Moved to the safe or bank</option><option value="TOP_UP">Added to the drawer</option></select></label>
                <label class="block"><span class="label">Amount</span><input type="number" step="any" min="0" class="input" name="cashamount" [(ngModel)]="cashAmount" /></label>
                @if (till()!.otherCash.length) {
                  <label class="block"><span class="label">Currency</span><select class="input" name="cashcur" [(ngModel)]="cashCurrency"><option [ngValue]="''">{{ base() }}</option>@for (c of till()!.otherCash; track c.currencyCode) { <option [ngValue]="c.currencyCode">{{ c.currencyCode }}</option> }</select></label>
                }
                <label class="block"><span class="label">{{ cashKind === 'PAID_OUT' ? 'Charge it to' : cashKind === 'DROP' ? 'Safe or bank account' : 'Take it from' }}</span>
                  <select class="input" name="cashaccount" [(ngModel)]="cashAccount"><option [ngValue]="null">Choose…</option>@for (a of cashAccounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
              </div>
              <label class="block"><span class="label">Reason</span><input class="input" name="cashreason" [(ngModel)]="cashReason" maxlength="160" placeholder="Delivery fuel, banked at 3pm, change float…" /></label>
              <div class="flex justify-end"><button class="btn" [disabled]="!cashAmount || !cashAccount || !cashReason.trim()" (click)="moveCash()">Record</button></div>
              @for (m of movements(); track m.id) { <div class="flex gap-2 border-b border-slate-100 py-1 text-sm dark:border-slate-800"><span class="w-20">{{ m.kind }}</span><span class="mr-auto">{{ m.reason }}</span><span class="tabular-nums">{{ m.currency }} {{ m.amount | number: '1.2-2' }}</span></div> }
            }
          </div>
        </div>
      </div>
    }
    @if (printing(); as data) { <app-sheet [data]="data" (closed)="closeSlip()" /> }
  `,
})
export class Sell implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');

  readonly mayPrice = this.session.can('POS.SALE.EDIT');
  readonly tills = signal<Till[]>([]);
  readonly till = signal<Till | null>(null);
  readonly products = signal<Product[]>([]);
  readonly methods = signal<Method[]>([]);
  readonly currencies = signal<{ code: string; rate: number }[]>([]);
  private readonly chosenCurrency = signal('');
  readonly customers = signal<{ id: number; name: string }[]>([]);
  readonly cart = signal<Line[]>([]);
  readonly paid = signal<Record<string, number>>({});
  readonly query = signal('');
  readonly busy = signal(false);
  readonly shift = signal<Summary | null>(null);
  readonly printing = signal<SheetData | null>(null);
  readonly fiscalDevice = signal(false);
  readonly panel = signal<'holds' | 'returns' | 'cash' | 'voucher' | 'join' | null>(null);
  readonly offers = signal<Record<number, Offer>>({});
  readonly shopper = signal<Shopper | null>(null);
  readonly loyaltyOn = signal(false);
  readonly issued = signal<{ code: string; amount: number; expiresOn: string } | null>(null);
  private scalePrefix = '';
  private quoted = true;
  private quoting = 0;
  coupon = '';
  references: Record<string, string> = {};
  voucherAmount: number | null = null;
  voucherMethod = 'Cash';
  voucherReference = '';
  join = { customerId: null as number | null, name: '', phone: '', cardNo: '' };
  readonly holds = signal<Held[]>([]);
  readonly foundSales = signal<(FoundSale & { createdBy?: string })[]>([]);
  readonly returnable = signal<Returnable | null>(null);
  readonly cashAccounts = signal<{ id: number; name: string }[]>([]);
  readonly movements = signal<{ id: number; kind: string; currency: string; amount: number; reason: string }[]>([]);
  readonly queue = signal<Queued[]>(JSON.parse(localStorage.getItem('akery-pos-queue') ?? '[]'));
  readonly offline = signal(!navigator.onLine);
  readonly flushing = signal(false);
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly onOnline = () => { this.offline.set(false); void this.flush(); };
  private readonly onOffline = () => this.offline.set(true);
  readonly needsHsCode = signal(false);
  readonly base = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency ?? '');
  readonly currency = computed(() => this.chosenCurrency() || this.base());
  readonly rate = computed(() => this.currencies().find(c => c.code === this.currency())?.rate ?? 1);
  readonly tenders = computed(() => ['Cash', ...this.methods().filter(m => m.name !== 'Cash' && (!m.currency || m.currency === this.currency())).map(m => m.name), 'Gift voucher',
    ...(this.shopper()?.canRedeem ? ['Loyalty points'] : []), ...((this.shopper()?.creditLimit ?? 0) > 0 ? ['On account'] : [])]);
  readonly found = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.products().filter(p => !q || `${p.name} ${p.code} ${p.barcode ?? ''}`.toLowerCase().includes(q)).slice(0, 60);
  });
  /** Rounded line by line, as the invoice is. */
  readonly totals = computed(() => {
    const inclusive = this.till()?.pricesIncludeTax;
    let total = 0, tax = 0;
    for (const l of this.cart()) {
      const amount = this.gross(l);
      const t = cents(inclusive ? (amount * l.product.taxRate) / (100 + l.product.taxRate) : (amount * l.product.taxRate) / 100);
      tax += t;
      total += inclusive ? amount : amount + t;
    }
    return { total: cents(total), tax: cents(tax) };
  });
  readonly balance = computed(() => cents(Object.values(this.paid()).reduce((a, b) => a + (b || 0), 0) - this.totals().total));

  openingFloat = 0;
  floats: Record<string, number> = {};
  countedOther: Record<string, number> = {};
  customerId: number | null = null;
  counted: number | null = null;
  note = '';
  findText = '';
  retQty: Record<number, number> = {};
  retMethod = 'Cash';
  retReason = '';
  cashKind = 'PAID_OUT';
  cashAmount: number | null = null;
  cashCurrency = '';
  cashAccount: number | null = null;
  cashReason = '';
  /** Stays the same until the sale succeeds, so pressing twice cannot sell twice. */
  private reference = crypto.randomUUID();

  ngOnDestroy(): void {
    clearInterval(this.timer);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
  }

  @HostListener('window:keydown', ['$event'])
  keys(e: KeyboardEvent): void {
    if (!this.till()?.shiftId || this.panel() || this.shift() || this.printing()) return;
    if (e.key === 'F2') { e.preventDefault(); this.focus(); }
    if (e.key === 'F8') { e.preventDefault(); void this.park(); }
    if (e.key === 'F9' && this.cart().length && this.balance() >= 0 && !this.busy()) { e.preventDefault(); void this.complete(); }
  }

  ngOnInit(): void {
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    this.timer = setInterval(() => void this.flush(), 20000);
    void this.flush();
    this.run(async () => {
      await this.loadTills();
      const open = this.tills().filter(t => t.shiftId);
      if (open.length === 1 && this.tills().length === 1) await this.choose(open[0]);
    });
  }

  private async loadTills(): Promise<void> {
    const all = (await firstValueFrom(this.http.get<{ tills: Till[] }>('/api/pos/tills'))).tills.filter(t => t.active);
    this.tills.set(this.session.me()?.branchId ? all : []);
    const current = this.till();
    if (current) this.till.set(all.find(t => t.id === current.id) ?? null);
  }

  async choose(t: Till): Promise<void> {
    this.till.set(t);
    this.chosenCurrency.set('');
    this.cart.set([]);
    this.paid.set({});
    await this.run(async () => {
      await this.loadProducts();
    });
    this.focus();
  }

  private async loadProducts(): Promise<void> {
    type Options = { loyalty?: boolean; scalePrefix?: string; products: Product[]; methods: Method[]; customers: { id: number; name: string }[]; currencies: { code: string; rate: number }[]; fiscal: boolean; needsHsCode: boolean };
    const key = 'akery-pos-products-' + this.till()!.id;
    let o: Options;
    try {
      o = await firstValueFrom(this.http.get<Options>('/api/pos/products', { params: { tillId: this.till()!.id } }));
      try { localStorage.setItem(key, JSON.stringify(o)); } catch { /* storage full: selling still works online */ }
    } catch (e) {
      // Without a connection the last list is used, so the till keeps selling.
      const saved = e instanceof HttpErrorResponse && e.status === 0 ? localStorage.getItem(key) : null;
      if (!saved) throw e;
      o = JSON.parse(saved) as Options;
      this.offline.set(true);
    }
    await this.loadHolds();
    this.currencies.set(o.currencies);
    this.fiscalDevice.set(o.fiscal);
    this.needsHsCode.set(o.needsHsCode);
    this.products.set(o.products);
    this.methods.set(o.methods);
    this.customers.set(o.customers);
    this.loyaltyOn.set(!!o.loyalty);
    this.scalePrefix = o.scalePrefix ?? '';
  }

  private focus(): void {
    setTimeout(() => this.search()?.nativeElement.focus());
  }

  open(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/pos/tills/${this.till()!.id}/open`, { openingFloat: this.openingFloat || 0, otherFloats: Object.fromEntries(Object.entries(this.floats).filter(([, v]) => v != null)) }));
      await this.loadTills();
      await this.loadProducts();
      this.focus();
    });
  }

  /** A scanner types the code and presses Enter. */
  enter(): void {
    const q = this.query().trim().toLowerCase();
    if (!q) return;
    const exact = this.products().find(p => p.barcode?.toLowerCase() === q || p.code.toLowerCase() === q);
    // A scale prints the item and its weight in the barcode: prefix, 5-digit item, 5-digit grams, check digit.
    if (!exact && this.scalePrefix && q.length === 13 && q.startsWith(this.scalePrefix)) {
      const weighed = this.products().find(p => p.barcode === q.slice(2, 7) || p.code === q.slice(2, 7));
      const grams = +q.slice(7, 12);
      if (weighed && grams > 0) {
        const line = this.cart().find(l => l.product.id === weighed.id);
        if (line) this.change(line, 'quantity', Math.round((line.quantity + grams / 1000) * 1000) / 1000);
        else { this.cart.update(c => [...c, { product: weighed, quantity: grams / 1000, unitPrice: this.priceOf(weighed), discount: 0 }]); this.requote(); }
        this.query.set('');
        return;
      }
    }
    const pick = exact ?? (this.found().length === 1 ? this.found()[0] : null);
    if (pick) {
      this.add(pick);
      this.query.set('');
    } else if (this.loyaltyOn() && !this.found().length) {
      const typed = this.query().trim();
      void this.run(async () => {
        const found = await firstValueFrom(this.http.get<{ customerId: number }>(`/api/pos/loyalty/card/${encodeURIComponent(typed)}`));
        this.query.set('');
        await this.chooseCustomer(found.customerId);
      });
    }
  }

  add(p: Product): void {
    const line = this.cart().find(l => l.product.id === p.id);
    if (line) this.change(line, 'quantity', line.quantity + 1);
    else { this.cart.update(c => [...c, { product: p, quantity: 1, unitPrice: this.priceOf(p), discount: 0 }]); this.requote(); }
  }

  /** Converted from the base price at the day's rate, rounded as the server does. */
  priceOf(p: Product): number {
    return this.rate() === 1 ? p.price : cents(p.price / this.rate());
  }

  /** The sale is re-priced; money already typed in belonged to the other currency. */
  useCurrency(code: string): void {
    this.chosenCurrency.set(code);
    this.paid.set({});
    this.cart.update(c => c.map(l => ({ ...l, unitPrice: this.priceOf(l.product) })));
    this.requote();
  }

  change(line: Line, key: 'quantity' | 'unitPrice' | 'discount', value: number): void {
    if (key === 'quantity' && value !== null && value <= 0) return this.remove(line);
    this.cart.update(c => c.map(l => l.product.id === line.product.id ? { ...l, [key]: value ?? 0 } : l));
    this.requote();
  }

  remove(line: Line): void {
    this.cart.update(c => c.filter(l => l.product.id !== line.product.id));
    this.requote();
  }

  gross(l: Line): number {
    const discount = Math.max(l.discount, this.offers()[l.product.id]?.discountPercent ?? 0);
    return cents(l.quantity * l.unitPrice - cents((l.quantity * l.unitPrice * discount) / 100));
  }

  /** Asks the server what today's offers take off this cart. */
  requote(): void {
    const turn = ++this.quoting;
    const items = this.cart().filter(l => l.quantity > 0).map(l => ({ productId: l.product.id, quantity: l.quantity, unitPrice: l.unitPrice }));
    if (!items.length) { this.offers.set({}); return; }
    firstValueFrom(this.http.post<Offer[]>('/api/pos/quote', { currencyCode: this.currency(), items, couponCode: this.coupon.trim() || null }))
      .then(list => { if (turn === this.quoting) { this.quoted = true; this.offers.set(Object.fromEntries(list.map(o => [o.productId, o]))); } })
      .catch(e => {
        if (turn !== this.quoting) return;
        this.quoted = false;
        this.offers.set({});
        if (!(e instanceof HttpErrorResponse && e.status === 0)) { this.coupon = ''; this.toast.error(message(e)); this.requote(); }
      });
  }

  async chooseCustomer(id: number | null): Promise<void> {
    this.customerId = id;
    this.shopper.set(null);
    this.paid.update(p => ({ ...p, 'Loyalty points': 0, 'On account': 0 }));
    if (id) await this.run(async () => this.shopper.set(await firstValueFrom(this.http.get<Shopper>(`/api/pos/customers/${id}`))));
  }

  needsRef(method: string): boolean {
    if (method === 'Gift voucher') return true;
    const m = this.methods().find(x => x.name === method);
    return !!m && (!!m.needsReference || m.kind === 'CARD');
  }

  changeOpen = false;
  changeAs: Record<string, number | null> = {};
  changeRefs: Record<string, string> = {};

  /** Methods the shop may hand change back with, and a voucher of its own. */
  changeMethods(): string[] {
    return [...this.methods().filter(m => m.givesChange && (!m.currency || m.currency === this.currency())).map(m => m.name), ...(this.currency() === this.base() ? ['Gift voucher'] : [])];
  }

  changeRef(method: string): boolean {
    return !!this.methods().find(m => m.name === method)?.needsReference;
  }

  private otherChange(): number {
    return cents(Object.values(this.changeAs).reduce<number>((t, v) => t + (v || 0), 0));
  }

  cashChange(): number {
    return cents(this.balance() - this.otherChange());
  }

  allChange(method: string): void {
    this.changeAs[method] = null;
    this.changeAs[method] = Math.max(0, this.cashChange());
  }

  openVoucher(): void {
    this.issued.set(null);
    this.voucherAmount = null;
    this.voucherMethod = 'Cash';
    this.voucherReference = '';
    this.panel.set('voucher');
  }

  sellVoucher(): Promise<void> {
    return this.run(async () => this.issued.set(await firstValueFrom(this.http.post<{ code: string; amount: number; expiresOn: string }>('/api/pos/vouchers',
      { tillId: this.till()!.id, amount: this.voucherAmount, method: this.voucherMethod, reference: this.voucherReference }))));
  }

  openJoin(): void {
    this.join = { customerId: this.customerId, name: '', phone: '', cardNo: '' };
    this.panel.set('join');
  }

  saveJoin(): Promise<void> {
    return this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ customerId: number }>('/api/pos/loyalty', { ...this.join, cardNo: this.join.cardNo.trim() }));
      await this.loadProducts();
      await this.chooseCustomer(out.customerId);
      this.panel.set(null);
      this.toast.success('Card given');
    });
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  pay(method: string, value: number | null): void {
    this.paid.update(p => ({ ...p, [method]: value ?? 0 }));
  }

  exact(method: string): void {
    const others = Object.entries(this.paid()).filter(([m]) => m !== method).reduce((t, [, v]) => t + (v || 0), 0);
    let due = Math.max(0, cents(this.totals().total - others));
    if (method === 'Loyalty points') due = Math.min(due, cents((this.shopper()?.pointsWorth ?? 0)));
    this.pay(method, due);
  }

  async complete(): Promise<void> {
    this.busy.set(true);
    const body = {
      tillId: this.till()!.id, clientRef: this.reference, customerId: this.customerId, currencyCode: this.currency(),
      items: this.cart().map(l => ({ productId: l.product.id, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discount })),
      tenders: Object.entries(this.paid()).filter(([, v]) => v > 0).map(([method, amount]) => ({ method, amount, reference: this.references[method]?.trim() || null })),
      couponCode: this.coupon.trim() || null,
      noPromotions: !this.quoted,
      changeAs: this.balance() > 0 ? Object.entries(this.changeAs).filter(([, v]) => !!v && v > 0).map(([method, amount]) => ({ method, amount, reference: this.changeRefs[method]?.trim() || null })) : [],
    };
    const label = `${this.currency()} ${money(this.totals().total)}`;
    await this.run(async () => {
      let sale: { id: number; changeGiven: number; fiscal: string; fiscalError?: string; changeAs?: { method: string; amount: number; code: string }[] };
      try {
        sale = await firstValueFrom(this.http.post<typeof sale>('/api/pos/sales', body));
      } catch (e) {
        if (!(e instanceof HttpErrorResponse && e.status === 0)) throw e;
        // No connection: keep the sale on this computer. Its reference makes sending it later safe, even twice.
        this.enqueue({ ref: this.reference, tillId: body.tillId, label, at: new Date().toLocaleTimeString(), body });
        this.reference = crypto.randomUUID();
        this.clearSale();
        this.offline.set(true);
        this.toast.success('No connection: the sale is saved and will be sent by itself. Give the customer the change shown.');
        return;
      }
      this.reference = crypto.randomUUID();
      this.clearSale();
      // The sale stands even if ZIMRA could not be reached; it can be sent again from the shift list.
      if (sale.fiscal === 'FAILED') this.toast.error('Sold, but not fiscalised yet: ' + sale.fiscalError);
      if (sale.changeGiven > 0) {
        const other = sale.changeAs ?? [];
        const cash = cents(sale.changeGiven - other.reduce((t, x) => t + x.amount, 0));
        this.toast.success([`Change ${this.currency()} ${money(sale.changeGiven)}`, ...(cash > 0 && other.length ? [`cash ${money(cash)}`] : []),
          ...other.map(x => `${x.method} ${money(x.amount)}${x.code ? ' (' + x.code + ')' : ''}`)].join(' · '));
      }
      await this.slip(sale.id);
      await this.loadProducts();
    });
    this.busy.set(false);
  }

  private clearSale(): void {
    this.cart.set([]);
    this.paid.set({});
    this.offers.set({});
    this.shopper.set(null);
    this.customerId = null;
    this.coupon = '';
    this.references = {};
    this.changeAs = {};
    this.changeRefs = {};
    this.changeOpen = false;
  }

  slip(id: number): Promise<void> {
    return this.run(async () => this.printing.set(receipt(await firstValueFrom(this.http.get<any>(`/api/pos/sales/${id}`)), this.session)));
  }

  closeSlip(): void {
    this.printing.set(null);
    this.focus();
  }

  showShift(): Promise<void> {
    this.counted = null;
    this.countedOther = {};
    this.note = '';
    return this.run(async () => this.shift.set(await firstValueFrom(this.http.get<Summary>(`/api/pos/tills/${this.till()!.id}/summary`))));
  }

  retryFiscal(id: number): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/pos/sales/${id}/fiscalise`, {}));
      await this.showShift();
    });
  }

  async voidSale(id: number): Promise<void> {
    const reason = prompt('Void this sale? The money must go back to the customer. Why is it being voided?');
    if (!reason?.trim()) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/pos/sales/${id}/void`, {}, { params: { reason: reason.trim() } }));
      await this.showShift();
      await this.loadProducts();
    });
  }

  closeShift(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ currencies: { currency: string; difference: number }[] }>(`/api/pos/tills/${this.till()!.id}/close`,
        { counted: this.counted, otherCounted: this.countedOther, note: this.note }));
      const off = r.currencies.filter(c => c.difference).map(c => `${c.difference > 0 ? 'over' : 'short'} ${c.currency} ${money(Math.abs(c.difference))}`);
      this.toast.success(off.length ? `Closed: ${off.join(', ')}` : 'Closed. The drawer balances');
      this.shift.set(null);
      this.till.set(null);
      await this.loadTills();
    });
  }

  // ---- offline queue

  private enqueue(q: Queued): void {
    this.queue.update(l => [...l, q]);
    this.saveQueue();
  }

  private saveQueue(): void {
    localStorage.setItem('akery-pos-queue', JSON.stringify(this.queue()));
  }

  discard(ref: string): void {
    if (!confirm('Throw this sale away? It was never recorded, so make sure the customer was not charged.')) return;
    this.queue.update(l => l.filter(q => q.ref !== ref));
    this.saveQueue();
  }

  /** Sends what waited for the connection, oldest first. A sale the server refuses stays visible with its reason. */
  async flush(): Promise<void> {
    if (this.flushing() || !this.queue().length) return;
    this.flushing.set(true);
    try {
      for (const q of [...this.queue()]) {
        if (q.error) continue;
        try {
          await firstValueFrom(this.http.post('/api/pos/sales', q.body));
          this.queue.update(l => l.filter(x => x.ref !== q.ref));
          this.offline.set(false);
        } catch (e) {
          if (e instanceof HttpErrorResponse && e.status === 0) { this.offline.set(true); break; }
          this.queue.update(l => l.map(x => x.ref === q.ref ? { ...x, error: message(e) } : x));
        }
        this.saveQueue();
      }
    } finally {
      this.flushing.set(false);
    }
    if (!this.queue().some(q => !q.error) && this.till()) await this.run(() => this.loadProducts());
  }

  // ---- parked sales

  private async loadHolds(): Promise<void> {
    this.holds.set(await firstValueFrom(this.http.get<Held[]>('/api/pos/holds', { params: { tillId: this.till()!.id } })));
  }

  heldCount(h: Held): number {
    try { return (JSON.parse(h.cart).lines ?? []).length; } catch { return 0; }
  }

  park(): Promise<void> {
    if (!this.cart().length) return Promise.resolve();
    const label = prompt('Name this parked sale', 'Customer ' + (this.holds().length + 1));
    if (!label?.trim()) return Promise.resolve();
    return this.run(async () => {
      const cart = JSON.stringify({ currency: this.currency(), customerId: this.customerId, lines: this.cart().map(l => ({ productId: l.product.id, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount })) });
      await firstValueFrom(this.http.post('/api/pos/holds', { tillId: this.till()!.id, label: label.trim(), cart }));
      this.clearSale();
      this.reference = crypto.randomUUID();
      await this.loadHolds();
      this.toast.success('Parked. Recall it from Parked.');
    });
  }

  openHolds(): Promise<void> {
    return this.run(async () => { await this.loadHolds(); this.panel.set('holds'); });
  }

  recall(h: Held): Promise<void> {
    return this.run(async () => {
      if (this.cart().length && !confirm('Replace the sale on the screen?')) return;
      const saved = JSON.parse(h.cart) as { currency: string; customerId: number | null; lines: { productId: number; quantity: number; unitPrice: number; discount: number }[] };
      this.chosenCurrency.set(this.currencies().some(c => c.code === saved.currency) ? saved.currency : '');
      const lines: Line[] = [];
      for (const l of saved.lines) {
        const product = this.products().find(p => p.id === l.productId);
        if (product) lines.push({ product, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount });
      }
      if (lines.length < saved.lines.length) this.toast.error('A product on it is no longer sold and was left out');
      this.cart.set(lines);
      this.paid.set({});
      this.requote();
      await this.chooseCustomer(saved.customerId);
      await firstValueFrom(this.http.delete(`/api/pos/holds/${h.id}`));
      await this.loadHolds();
      this.panel.set(null);
      this.focus();
    });
  }

  dropHold(h: Held): Promise<void> {
    if (!confirm('Delete the parked sale "' + h.label + '"?')) return Promise.resolve();
    return this.run(async () => { await firstValueFrom(this.http.delete(`/api/pos/holds/${h.id}`)); await this.loadHolds(); });
  }

  // ---- returns

  openReturns(): Promise<void> {
    this.returnable.set(null);
    this.findText = '';
    this.panel.set('returns');
    return this.findSales();
  }

  findSales(): Promise<void> {
    return this.run(async () => this.foundSales.set(await firstValueFrom(this.http.get<FoundSale[]>('/api/pos/sales/search', { params: { q: this.findText } }))));
  }

  pickSale(x: FoundSale): Promise<void> {
    return this.run(async () => {
      this.retQty = {};
      this.retMethod = 'Cash';
      this.retReason = '';
      this.returnable.set(await firstValueFrom(this.http.get<Returnable>(`/api/pos/sales/${x.id}/returnable`)));
    });
  }

  returnItems(): { productId: number; quantity: number }[] {
    return Object.entries(this.retQty).filter(([, q]) => q > 0).map(([id, quantity]) => ({ productId: +id, quantity }));
  }

  giveBack(): Promise<void> {
    const r = this.returnable()!;
    return this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ refunded: number; currency: string; method: string; fiscalised: boolean; voucherCode: string }>(`/api/pos/sales/${r.sale.id}/return`,
        { tillId: this.till()!.id, items: this.returnItems(), method: this.retMethod, reason: this.retReason.trim() }));
      this.toast.success(`Give back ${out.currency} ${money(out.refunded)} (${out.method})${out.voucherCode ? ' voucher ' + out.voucherCode : ''}${out.fiscalised ? '. The sale was fiscalised: raise a fiscal credit note too' : ''}`);
      this.returnable.set(null);
      this.panel.set(null);
      await this.loadProducts();
    });
  }

  // ---- cash in and out

  openCash(): Promise<void> {
    this.cashKind = 'PAID_OUT';
    this.cashAmount = null;
    this.cashCurrency = '';
    this.cashAccount = null;
    this.cashReason = '';
    return this.run(async () => {
      this.cashAccounts.set(await firstValueFrom(this.http.get<{ id: number; name: string }[]>('/api/pos/cash-accounts')));
      await this.loadMovements();
      this.panel.set('cash');
    });
  }

  private async loadMovements(): Promise<void> {
    this.movements.set(await firstValueFrom(this.http.get<{ id: number; kind: string; currency: string; amount: number; reason: string }[]>(`/api/pos/tills/${this.till()!.id}/cash`)));
  }

  moveCash(): Promise<void> {
    return this.run(async () => {
      const out = await firstValueFrom(this.http.post<{ expected: number; currency: string }>(`/api/pos/tills/${this.till()!.id}/cash`,
        { kind: this.cashKind, amount: this.cashAmount, currencyCode: this.cashCurrency || null, accountId: this.cashAccount, reason: this.cashReason.trim() }));
      this.toast.success(`Recorded. The drawer should now hold ${out.currency} ${money(out.expected)}`);
      this.cashAmount = null;
      this.cashReason = '';
      await this.loadMovements();
    });
  }

  // ---- X report

  printReport(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.get<any>(`/api/pos/shifts/${this.till()!.shiftId}/report`));
      const rows: (string | number)[][] = [];
      for (const x of r.sales) rows.push([`Sales ${x.currency} (${x.count})`, money(x.total)]);
      for (const x of r.tax) rows.push([`Tax in sales ${x.currency}`, money(x.tax)], [`Discounts given ${x.currency}`, money(x.discounts)]);
      for (const x of r.tenders) rows.push([`Taken by ${x.method} ${x.currency}`, money(x.amount)]);
      for (const x of r.voids) rows.push([`Void ${x.number}: ${x.reason}`, money(x.total)]);
      for (const x of r.returns) rows.push([`Return ${x.number} by ${x.method}: ${x.reason}`, money(x.amount)]);
      for (const x of r.movements) rows.push([`${x.kind.replace('_', ' ')} ${x.currency}: ${x.reason}`, money(x.amount)]);
      this.printing.set({
        type: 'till-receipt', title: `${r.kind} report`, number: `${r.kind}-${r.shift.id}`, party: ['Till', r.shift.till],
        facts: [['Opened', `${r.shift.openedAt} by ${r.shift.openedBy}`], ['Closed', r.shift.closedAt ? `${r.shift.closedAt} by ${r.shift.closedBy}` : 'Still open']],
        headings: ['Item', 'Amount'], rows,
        totals: r.drawers.flatMap((d: any) => [
          [`${d.currency} drawer should hold`, money(d.expected)],
          ...(d.counted != null ? [[`${d.currency} counted`, money(d.counted)], [`${d.currency} difference`, money(d.difference)]] : []),
        ]) as [string, string][],
      });
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
