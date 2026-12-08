import { HttpClient } from '@angular/common/http';
import { Component, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Icon } from '../../shared/icon';
import { PRESETS, Template, typeOf } from '../../shared/templates/model';
import { TemplateView } from '../../shared/templates/render';

export interface SheetData {
  /** Which design to use, when the title alone does not say. */
  type?: string;
  title: string;
  number: string;
  /** Who it is addressed to, e.g. ["Supplier", "Maker Ltd"]. */
  party: [string, string];
  /** Address and tax numbers under the name. */
  partyDetails?: string[];
  /** Blocks under the totals, such as bank details and terms. */
  blocks?: [string, string][];
  facts: [string, string][];
  headings: string[];
  rows: (string | number)[][];
  totals: [string, string][];
  notes?: string | null;
  signature?: string;
  /** Internal documents such as payslips leave off the customer footer. */
  noFooter?: boolean;
  /** Present once ZIMRA has the receipt. */
  fiscal?: { deviceId?: string | null; receiptGlobalNo: number | null; fiscalDayNo: number | null; receiptId: string | null; qrUrl: string | null };
}

/** A document laid out for paper, shown over the screen, in the company's default design. Printing prints only this. */
@Component({
  selector: 'app-sheet',
  imports: [Icon, TemplateView],
  template: `
    <div class="sheet-backdrop modal-backdrop !items-start overflow-auto">
      <div class="w-max max-w-full">
        <div class="mb-3 flex justify-end gap-2 print:hidden">
          <button class="btn" [disabled]="!template()" (click)="print()"><app-icon name="print" /> Print or save as PDF</button>
          <button class="btn-light" (click)="closed.emit()">Close</button>
        </div>
        @if (template(); as t) { <app-template-view [template]="t" [data]="data()" /> }
      </div>
    </div>
  `,
})
export class Sheet implements OnInit, OnDestroy {
  /** The design places everything itself, so the paper takes no margin of its own (later pages keep one top and bottom). */
  private readonly paper = document.head.appendChild(document.createElement('style'));

  ngOnDestroy(): void {
    this.paper.remove();
  }

  private readonly http = inject(HttpClient);
  readonly data = input.required<SheetData>();
  readonly closed = output<void>();
  readonly template = signal<Template | null>(null);

  async ngOnInit(): Promise<void> {
    let chosen: Template | undefined;
    try {
      const active = await firstValueFrom(this.http.get<Record<string, Template>>('/api/document-templates/active'));
      const type = typeOf(this.data());
      chosen = active[type] ?? (type === 'till-receipt' ? undefined : active['*']);
    } catch {
      // The document must still print.
    }
    const template = chosen?.elements ? chosen : this.data().type === 'till-receipt' ? PRESETS.find(p => p.template.page.size === 'receipt')!.template : PRESETS[0].template;
    const size = { A4: 'A4', letter: 'letter', receipt: '80mm 297mm' }[template.page.size];
    this.paper.textContent = `@page { size: ${size}; margin: 10mm 0; } @page :first { margin: 0; }`;
    this.template.set(template);
  }

  print(): void {
    window.print();
  }
}

export const money = (n: number): string => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
