import { NgTemplateOutlet } from '@angular/common';
import { afterEveryRender, Component, computed, effect, ElementRef, inject, input, signal } from '@angular/core';
import type { SheetData } from '../../features/inventory/sheet';
import { Session } from '../../core/session';
import { CompanyDetails } from '../company-details';
import { Element, element, FONTS, PAGE_SIZES, Template } from './model';

/**
 * Draws a document with a design. All content is bound as text, so nothing in a design or a document can run.
 * When printing, the items table grows with its lines and whatever was placed under it moves down.
 */
@Component({
  selector: 'app-template-view',
  imports: [CompanyDetails, NgTemplateOutlet],
  template: `
    <article class="sheet relative mx-auto text-slate-900 shadow-2xl" [style.width.mm]="width()" [style.background]="template().page.color"
      [style.min-height.mm]="template().page.size === 'receipt' ? null : height()" [style.height.mm]="design() ? height() : null" [class.overflow-hidden]="design()">
      @if (design()) {
        @for (el of template().elements; track $index) { <ng-container *ngTemplateOutlet="draw; context: { el: el, top: el.y }" /> }
      } @else if (template().page.size === 'receipt') {
        @if (stamp()) { <div class="mx-2 border-2 border-red-600 py-0.5 text-center text-sm font-bold text-red-600">{{ stamp() }}</div> }
        <div class="flex flex-col gap-[2mm] py-[3mm]">
          @for (el of flowing(); track $index) {
            <div [style.margin-left.mm]="el.x" [style.width.mm]="el.w" [style.background]="background(el)" [style.height.mm]="el.type === 'line' ? el.h : null">
              <ng-container *ngTemplateOutlet="content; context: { el: el }" />
            </div>
          }
          @for (el of extra(); track $index) { <div class="mx-[3mm]"><ng-container *ngTemplateOutlet="content; context: { el: el }" /></div> }
        </div>
      } @else {
        @if (stamp()) { <div class="absolute top-1 right-2 z-10 border-2 border-red-600 px-2 py-0.5 text-sm font-bold text-red-600">{{ stamp() }}</div> }
        <div class="relative" [style.height.mm]="layout().top + grown().above">
          @for (el of layout().above; track $index) { <ng-container *ngTemplateOutlet="draw; context: { el: el, top: el.y + shift(el) }" /> }
        </div>
        @if (layout().items; as table) {
          <div class="relative" [style.margin-left.mm]="table.x" [style.width.mm]="table.w" [style.min-height.mm]="table.h">
            <ng-container *ngTemplateOutlet="content; context: { el: table }" />
          </div>
        }
        <div class="relative" style="break-inside: avoid" [style.height.mm]="layout().below + grown().under">
          @for (el of layout().under; track $index) { <ng-container *ngTemplateOutlet="draw; context: { el: el, top: el.y - layout().split + shift(el) }" /> }
        </div>
        @if (extra().length) {
          <div class="relative px-[12mm] pb-[8mm]">
            @for (el of extra(); track $index) { <div class="mt-3"><ng-container *ngTemplateOutlet="content; context: { el: el }" /></div> }
          </div>
        }
      }
    </article>

    <ng-template #draw let-el="el" let-top="top">
      <div class="absolute flex flex-col" [style.left.mm]="el.x" [style.top.mm]="top" [style.width.mm]="el.w" [style.height.mm]="el.h" [style.opacity]="el.opacity"
        [style.background]="background(el)" [style.border]="el.borderWidth ? el.borderWidth + 'mm solid ' + (el.borderColor || '#94a3b8') : null"
        [style.border-radius]="el.shape === 'ellipse' ? '50%' : el.radius + 'mm'" [style.padding.mm]="el.padding"
        [style.justify-content]="el.valign === 'middle' ? 'center' : el.valign === 'bottom' ? 'flex-end' : 'flex-start'">
        <ng-container *ngTemplateOutlet="content; context: { el: el }" />
      </div>
    </ng-template>

    <ng-template #content let-el="el">
      <div class="max-w-full shrink-0" [attr.data-at]="template().elements.indexOf(el)" [style.font-family]="font(el)" [style.font-size.pt]="el.size" [style.color]="el.color" [style.font-weight]="el.bold ? 700 : null"
        [style.font-style]="el.italic ? 'italic' : null" [style.text-decoration]="el.underline ? 'underline' : null" [style.text-transform]="el.upper ? 'uppercase' : null"
        [style.text-align]="el.align" [style.letter-spacing.em]="el.spacing" [style.line-height]="el.lineHeight">
        @switch (el.type) {
          @case ('text') { <div class="break-words whitespace-pre-line">{{ fill(el.text) }}</div> }
          @case ('value') { @if (value(el.field)) { <div class="break-words whitespace-pre-line">{{ el.text ? el.text + ' ' : '' }}{{ value(el.field) }}</div> } }
          @case ('logo') {
            @if (el.src || logo()) { <img [src]="el.src || logo()" alt="" class="block w-full" [style.height.mm]="inner(el)" [style.object-fit]="fit(el)" [style.object-position]="el.align + ' center'" /> }
            @else if (design()) { <span class="text-slate-400">[Your logo: upload one on the right]</span> }
          }
          @case ('picture') {
            @if (el.src) { <img [src]="el.src" alt="" class="block w-full" [style.height.mm]="inner(el)" [style.object-fit]="fit(el)" [style.object-position]="el.align + ' center'" /> }
            @else if (design()) { <span class="text-slate-400">[Choose a picture]</span> }
          }
          @case ('company') { <app-company-details [showLogo]="false" /> }
          @case ('party') {
            <div class="uppercase opacity-60" style="font-size: 0.85em">{{ data().party[0] }}</div><div class="font-semibold" style="font-size: 1.2em">{{ data().party[1] }}</div>
            @for (l of data().partyDetails; track $index) { <div>{{ l }}</div> }
          }
          @case ('details') { @for (f of data().facts; track f[0]) { @if (f[1]) { <div class="break-words"><span class="opacity-60">{{ f[0] }}: </span><span class="font-medium">{{ f[1] }}</span></div> } } }
          @case ('items') {
            <table class="w-full" style="border-collapse: collapse">
              <thead><tr [style.background]="el.tableStyle === 'plain' ? null : el.headFill || template().page.accent" [style.color]="el.tableStyle === 'plain' ? null : el.headColor"
                [style.border-bottom]="el.tableStyle === 'plain' ? '1.5px solid #1e293b' : null">
                @if (el.numbers) { <th class="px-1.5 py-1 text-left">#</th> }
                @for (h of data().headings; track h; let first = $first) { <th class="px-1.5 py-1 font-semibold" [style.text-align]="first ? 'left' : 'right'">{{ h }}</th> }</tr></thead>
              <tbody>
                @for (row of data().rows; track $index; let odd = $odd; let n = $index) {
                  <tr [style.background]="el.tableStyle === 'striped' && odd ? '#f1f5f9' : null" [style.border-bottom]="el.tableStyle === 'lines' || el.tableStyle === 'striped' ? '1px solid #e2e8f0' : null">
                    @if (el.numbers) { <td class="px-1.5 py-1 text-left" [style.border]="el.tableStyle === 'grid' ? '1px solid #cbd5e1' : null">{{ n + 1 }}</td> }
                    @for (cell of row; track $index; let first = $first) {
                      <td class="px-1.5 py-1" [style.text-align]="first ? 'left' : 'right'" [style.border]="el.tableStyle === 'grid' ? '1px solid #cbd5e1' : null">{{ cell }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          }
          @case ('totals') {
            @for (t of data().totals; track t[0]; let last = $last) {
              <div class="flex justify-between gap-4 py-0.5" [style.border-top]="last ? '2px solid ' + template().page.accent : null" [style.font-weight]="last ? 700 : null" [style.font-size]="last ? '1.2em' : null"><span>{{ t[0] }}</span><span>{{ t[1] }}</span></div>
            }
          }
          @case ('notes') { <div class="whitespace-pre-line">{{ data().notes }}</div> }
          @case ('extras') { @for (x of data().blocks; track x[0]) { <div class="mb-1.5"><strong>{{ x[0] }}</strong><div class="break-words whitespace-pre-line">{{ x[1] }}</div></div> } }
          @case ('signature') {
            @if (data().signature) {
              <div class="flex gap-10 pt-6 text-left"><div class="flex-1 border-t border-current pt-1">{{ data().signature }}: name and signature</div><div class="w-32 border-t border-current pt-1">Date</div></div>
            }
          }
          @case ('qr') { @if (qr()) { <img [src]="qr()" alt="ZIMRA verification QR code" class="inline-block" [style.width.mm]="size(el)" [style.height.mm]="size(el)" /> } @else if (design()) { <span class="text-slate-400">[QR]</span> } }
          @case ('fiscal') {
            @if (data().fiscal; as f) {
              <div class="break-all">Fiscal receipt no: {{ f.receiptGlobalNo ?? '—' }} · Fiscal day: {{ f.fiscalDayNo ?? '—' }}@if (f.deviceId) { · Device: {{ f.deviceId }} }</div>
              @if (code(f.qrUrl); as c) { <div class="break-all">Verification code: {{ c }}</div> }
              @if (f.receiptId) { <div class="break-all">Receipt ID: {{ f.receiptId }}</div> }
              @if (f.qrUrl) { <div class="break-all">Verify at: {{ f.qrUrl }}</div> }
            }
          }
          @case ('footer') { @if (!data().noFooter) { <div class="whitespace-pre-line">{{ el.text ? fill(el.text) : settings()['print.footer'] }}</div> } }
        }
      </div>
    </ng-template>
  `,
})
export class TemplateView {
  private readonly session = inject(Session);
  readonly template = input.required<Template>();
  readonly data = input.required<SheetData>();
  /** In the designer everything stays exactly where it was put. */
  readonly design = input(false);
  readonly qr = signal('');

  readonly width = computed(() => PAGE_SIZES[this.template().page.size][0]);
  readonly height = computed(() => PAGE_SIZES[this.template().page.size][1]);
  readonly settings = computed(() => this.session.me()?.settings ?? {});
  readonly logo = computed(() => this.settings()['print.showLogo'] !== 'false' ? this.settings()['brand.logo'] || '' : '');

  readonly layout = computed(() => {
    const all = this.template().elements;
    const items = all.find(e => e.type === 'items');
    const bottom = (list: Element[], from: number) => list.reduce((m, e) => Math.max(m, e.y + e.h - from), 0);
    if (!items) return { items: null, above: all, under: [] as Element[], top: bottom(all, 0), below: 0, split: 0 };
    const split = items.y + items.h;
    const above = all.filter(e => e !== items && e.y < split - 0.5);
    const under = all.filter(e => e !== items && e.y >= split - 0.5);
    return { items, above, under, top: items.y, below: bottom(under, split), split };
  });

  /** A design must not lose content: what it has no place for is printed after it. */
  readonly extra = computed(() => {
    const d = this.data(), all = this.template().elements;
    const has = (type: string) => all.some(e => e.type === type);
    const shows = (field: string) => all.some(e => e.type === 'value' && e.field === field || e.type === 'text' && e.text.includes(`{${field}}`));
    const missing: Element[] = [];
    const add = (type: Element['type'], more: Partial<Element> = {}) => missing.push(element(type, 0, 0, 182, 0, more));
    if (!shows('title')) add('value', { field: 'title', bold: true, upper: true, size: 14 });
    if (!shows('number')) add('value', { field: 'number', bold: true });
    if (!has('party') && !shows('party')) add('party');
    if (!has('details') && !(shows('date') && shows('currency'))) add('details');
    if (!has('items')) add('items');
    if (!has('totals') && d.totals.length) add('totals');
    if (!has('notes') && d.notes) add('notes');
    if (!has('extras') && d.blocks?.length) add('extras');
    if (!has('signature') && d.signature) add('signature');
    if (d.fiscal && !has('qr')) add('qr', { w: 28, h: 28 });
    if (d.fiscal && !has('fiscal')) add('fiscal');
    return missing;
  });

  /** "DRAFT" or "CANCELLED" is stamped on the page when no list of details is there to say it. */
  readonly stamp = computed(() => this.template().elements.some(e => e.type === 'details') ? '' : this.data().facts.find(f => f[0] === 'Status')?.[1] ?? '');

  /** On a till slip everything follows on in the order it was placed, top to bottom. */
  readonly flowing = computed(() => [...this.template().elements].sort((a, b) => a.y - b.y || a.x - b.x));
  /** How far each element is pushed down by longer text above it, in millimetres. */
  private readonly shifts = signal<number[]>([]);
  readonly grown = signal({ above: 0, under: 0 });
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  shift(el: Element): number {
    return this.shifts()[this.template().elements.indexOf(el)] ?? 0;
  }

  /** Measures the printed text and moves things out of its way. The designer shows boxes exactly as placed. */
  private reflow(): void {
    if (this.design() || this.template().page.size === 'receipt') return;
    const elements = this.template().elements;
    const heights = elements.map((e, i) => {
      const content = this.host.querySelector<HTMLElement>(`[data-at="${i}"]`);
      // Backgrounds and pictures keep their size; only words can outgrow their box.
      return content && TEXTUAL.has(e.type) ? Math.max(e.h, content.offsetHeight / PX_PER_MM + 2 * e.padding) : e.h;
    });
    const shifts = elements.map(() => 0);
    const order = elements.map((_, i) => i).sort((a, b) => elements[a].y - elements[b].y);
    for (const i of order) {
      const e = elements[i];
      for (const j of order) {
        const f = elements[j];
        const moved = shifts[j] > 0 || heights[j] > f.h + 0.5;
        if (moved && f.y < e.y && f.x < e.x + e.w && e.x < f.x + f.w) shifts[i] = Math.max(shifts[i], f.y + shifts[j] + heights[j] + 1 - e.y);
      }
    }
    const { above, under, top, below, split } = this.layout();
    const extra = (list: Element[], from: number, size: number) =>
      Math.max(0, ...list.map(e => { const i = elements.indexOf(e); return e.y - from + shifts[i] + heights[i] - size; }));
    const grown = { above: extra(above, 0, top), under: extra(under, split, below) };
    const round = (n: number) => Math.round(n * 2) / 2;
    const next = shifts.map(round);
    if (next.join() !== this.shifts().join()) this.shifts.set(next);
    if (round(grown.above) !== this.grown().above || round(grown.under) !== this.grown().under) this.grown.set({ above: round(grown.above), under: round(grown.under) });
  }

  constructor() {
    afterEveryRender(() => this.reflow());
    effect(async () => {
      const url = this.data().fiscal?.qrUrl;
      if (!url) {
        this.qr.set('');
        return;
      }
      const { toDataURL } = await import('qrcode');
      this.qr.set(await toDataURL(url, { margin: 0, width: 300 }));
    });
  }

  /** The room inside the box, which the picture fills. */
  inner(el: Element): number {
    return Math.max(1, el.h - 2 * (el.padding + el.borderWidth));
  }

  fit(el: Element): string {
    return el.fit === 'stretch' ? 'fill' : el.fit || 'contain';
  }

  /** ZIMRA ends the QR address with device (10), date (8), receipt number (10) and the 16 character verification code. */
  code(url: string | null): string {
    const found = url?.match(/\/\d{28}([0-9A-Za-z]{16})$/)?.[1];
    return found ? found.toUpperCase().replace(/(.{4})(?=.)/g, '$1-') : '';
  }

  size(el: Element): number {
    return Math.min(el.w || 28, el.h || 28);
  }

  font(el: Element): string {
    return FONTS[el.font];
  }

  background(el: Element): string | null {
    if (!el.fill && el.type !== 'line') return null;
    if (el.type === 'line') return el.fill || '#cbd5e1';
    const to = { right: 'to right', down: 'to bottom', diagonal: '135deg' }[el.gradient];
    return el.fill2 ? `linear-gradient(${to}, ${el.fill}, ${el.fill2})` : el.fill;
  }

  value(field: string): string {
    const me = this.session.me();
    const c = me?.companies.find(x => x.id === me.companyId);
    const b = c?.branches.find(x => x.id === me?.branchId);
    const d = this.data();
    const fact = (name: string) => d.facts.find(f => f[0] === name)?.[1];
    const values: Record<string, string | null | undefined> = {
      title: d.title, number: d.number, date: fact('Date'), due: fact('Due'), currency: fact('Currency'), reference: fact('Reference'),
      party: d.party[1], partyDetails: d.partyDetails?.join('\n'), total: d.totals.at(-1)?.[1],
      company: b?.tradingName || c?.tradingName || c?.name, address: c?.address, phone: b?.phone || c?.phone, email: b?.email || c?.email,
      website: c?.website, tin: c?.taxNumber, vat: c?.vatNumber, bp: c?.bpNumber, branch: b?.name,
    };
    return values[field] ?? '';
  }

  /** {phone}, {number} and the like are filled in; anything else in braces is left as written. */
  fill(text: string): string {
    return text.split('\n').map(line => {
      // "TIN: {tin}" goes altogether when there is no TIN, and so does a line left with nothing in it.
      const filled = line.replace(/(?:[A-Za-z][A-Za-z ]*:[ \t]*)?\{(\w+)\}/g, (all, key) =>
        !KNOWN.has(key) ? all : this.value(key) ? all.replace('{' + key + '}', () => this.value(key)) : '');
      return line.includes('{') && !filled.trim() ? null : filled.trim();
    }).filter(line => line !== null).join('\n');
  }
}

const PX_PER_MM = 96 / 25.4;
const TEXTUAL = new Set(['text', 'value', 'company', 'party', 'details', 'totals', 'notes', 'extras', 'fiscal', 'footer', 'signature']);
const KNOWN = new Set(['title', 'number', 'date', 'due', 'currency', 'reference', 'party', 'partyDetails', 'total', 'company', 'address', 'phone', 'email', 'website', 'tin', 'vat', 'bp', 'branch']);
