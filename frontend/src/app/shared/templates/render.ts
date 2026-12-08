import { Component, computed, inject, input, output } from '@angular/core';
import type { SheetData } from '../../features/inventory/sheet';
import { Session } from '../../core/session';
import { CompanyDetails } from '../company-details';
import { Block, block, BlockType, Template } from './model';

/** Whatever a design leaves out, these still print if the document has them: a layout must not lose content. */
const ESSENTIAL: BlockType[] = ['title', 'party', 'facts', 'items', 'totals', 'notes', 'extras'];

/** Draws a document with a design. All content is bound as text, so nothing in a design or a document can run. */
@Component({
  selector: 'app-template-view',
  imports: [CompanyDetails],
  template: `
    <article class="sheet mx-auto flex flex-wrap content-start bg-white text-slate-900 shadow-2xl"
      [style.max-width]="template().page.size === 'receipt' ? '80mm' : template().page.size === 'letter' ? '216mm' : '210mm'"
      [style.padding.mm]="template().page.margin" [style.font-size.px]="template().page.fontSize" [style.font-family]="font()">
      @for (b of blocks(); track $index; let i = $index) {
        <div class="relative px-1.5 py-1.5" [style.width]="width(b)" [style.margin-left]="b.align === 'right' && b.width !== 'full' ? 'auto' : null"
          [style.text-align]="b.align" [style.color]="b.color || null" [style.background]="b.type !== 'line' ? b.background || null : null"
          [style.font-size.px]="b.fontSize || null" [style.font-weight]="b.bold ? 700 : null"
          [style.border-top]="edge(b, 'top')" [style.border-bottom]="edge(b, 'bottom')" [style.border-left]="edge(b, 'left')" [style.border-right]="edge(b, 'right')"
          [class.cursor-pointer]="selectable()" [class.outline-2]="selectable() && selected() === i" [class.outline-dashed]="selectable() && selected() === i"
          [class.outline-amber-500]="selectable() && selected() === i" (click)="selectable() && picked.emit(i)">
          @switch (b.type) {
            @case ('logo') { @if (logo()) { <img [src]="logo()" alt="" class="inline-block max-w-full" [style.max-height.px]="b.height || 64" /> } @else if (selectable()) { <span class="text-slate-400">[Your logo]</span> } }
            @case ('image') { @if (b.src) { <img [src]="b.src" alt="" class="inline-block max-w-full" [style.max-height.px]="b.height || 120" /> } @else if (selectable()) { <span class="text-slate-400">[Choose a picture]</span> } }
            @case ('company') { <app-company-details [showLogo]="false" /> }
            @case ('title') {
              <div class="font-bold tracking-wide uppercase" style="font-size: 2em" [style.color]="b.color || template().page.color">{{ data().title }}</div>
              <div class="font-semibold">{{ data().number }}</div>
            }
            @case ('party') {
              <div class="text-[0.85em] uppercase opacity-60">{{ data().party[0] }}</div><div class="font-semibold" style="font-size: 1.25em">{{ data().party[1] }}</div>
              @for (l of data().partyDetails; track $index) { <div>{{ l }}</div> }
            }
            @case ('facts') { @for (f of data().facts; track f[0]) { @if (f[1]) { <div class="break-words"><span class="opacity-60">{{ f[0] }}: </span><span class="font-medium">{{ f[1] }}</span></div> } } }
            @case ('items') {
              <table class="w-full" [style.border-collapse]="'collapse'">
                <thead><tr [style.background]="b.tableStyle === 'plain' ? null : template().page.color" [style.color]="b.tableStyle === 'plain' ? null : '#ffffff'"
                  [style.border-bottom]="b.tableStyle === 'plain' ? '2px solid #1e293b' : null">
                  @for (h of data().headings; track h; let first = $first) { <th class="px-2 py-1.5 font-semibold" [style.text-align]="first ? 'left' : 'right'">{{ h }}</th> }</tr></thead>
                <tbody>
                  @for (row of data().rows; track $index; let odd = $odd) {
                    <tr [style.background]="b.tableStyle === 'striped' && odd ? '#f1f5f9' : null" [style.border-bottom]="b.tableStyle === 'lines' ? '1px solid #e2e8f0' : null">
                      @for (cell of row; track $index; let first = $first) {
                        <td class="px-2 py-1.5" [style.text-align]="first ? 'left' : 'right'" [style.border]="b.tableStyle === 'grid' ? '1px solid #cbd5e1' : null">{{ cell }}</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('totals') {
              @for (t of data().totals; track t[0]; let last = $last) {
                <div class="flex justify-between gap-4 py-0.5" [style.border-top]="last ? '2px solid ' + template().page.color : null" [style.font-weight]="last ? 700 : null" [style.font-size]="last ? '1.2em' : null"><span>{{ t[0] }}</span><span>{{ t[1] }}</span></div>
              }
            }
            @case ('notes') { <div class="whitespace-pre-line">{{ data().notes }}</div> }
            @case ('extras') { @for (x of data().blocks; track x[0]) { <div class="mb-2"><strong>{{ x[0] }}</strong><div class="break-words whitespace-pre-line">{{ x[1] }}</div></div> } }
            @case ('text') { <div class="whitespace-pre-line">{{ fill(b.text) }}</div> }
            @case ('signature') {
              @if (data().signature || selectable()) {
                <div class="mt-10 flex gap-10 text-left"><div class="flex-1 border-t border-current pt-1">{{ data().signature || 'Signature' }}: name and signature</div><div class="w-32 border-t border-current pt-1">Date</div></div>
              }
            }
            @case ('line') { <div [style.height.px]="b.height || 1" [style.background]="b.color || '#cbd5e1'"></div> }
            @case ('spacer') { <div [style.height.px]="b.height || 16"></div> }
            @case ('footer') { @if (!data().noFooter) { <div class="whitespace-pre-line opacity-70">{{ b.text ? fill(b.text) : settings()['print.footer'] }}</div> } }
          }
        </div>
      }
    </article>
  `,
})
export class TemplateView {
  private readonly session = inject(Session);
  readonly template = input.required<Template>();
  readonly data = input.required<SheetData>();
  readonly selectable = input(false);
  readonly selected = input<number | null>(null);
  readonly picked = output<number>();

  readonly settings = computed(() => this.session.me()?.settings ?? {});
  readonly logo = computed(() => this.settings()['print.showLogo'] !== 'false' ? this.settings()['brand.logo'] || '' : '');
  readonly blocks = computed(() => {
    const blocks = this.template().blocks;
    const missing = ESSENTIAL.filter(t => !blocks.some(b => b.type === t)).map(t => block(t));
    return [...blocks, ...missing];
  });
  readonly font = computed(() => ({ sans: 'Inter, "Segoe UI", sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: '"Consolas", "Courier New", monospace' })[this.template().page.font]);

  width(b: Block): string {
    return { full: '100%', half: '50%', third: '33.333%', 'two-thirds': '66.666%' }[b.width];
  }

  edge(b: Block, side: string): string | null {
    const on = b.border === 'box' || b.border === side;
    return on ? `${side === 'left' && b.border === 'left' ? 4 : 1}px solid ${side === 'left' && b.border === 'left' ? this.template().page.color : '#94a3b8'}` : null;
  }

  fill(text: string): string {
    const me = this.session.me();
    const c = me?.companies.find(x => x.id === me.companyId);
    const d = this.data();
    const values: Record<string, string | null | undefined> = {
      'company.name': c?.tradingName || c?.name, 'company.phone': c?.phone, 'company.email': c?.email, 'company.address': c?.address,
      'company.vatNumber': c?.vatNumber, 'company.tin': c?.taxNumber, 'document.title': d.title, 'document.number': d.number,
      'party.name': d.party[1], total: d.totals.at(-1)?.[1],
    };
    return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (all, key) => key in values ? values[key] ?? '' : all);
  }
}
