import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

/** The lender's own wording for the loan agreement. The words in double curly brackets are filled in from each loan. */
@Component({
  imports: [FormsModule, FormHead],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="book" title="Loan agreement wording" subtitle="The text printed on every loan agreement" />
      <section class="section">
        <p class="mb-2 text-sm text-slate-500">Write plain paragraphs. A line starting with <b># </b> is the title, <b>## </b> is a heading, and a blank line starts a new paragraph. Have a lawyer check the wording before you use it.</p>
        <textarea class="input font-mono text-xs" rows="26" name="body" [(ngModel)]="body" aria-label="Agreement wording" [disabled]="!can('LON.WORDING.EDIT')"></textarea>
        <div class="mt-3 flex flex-wrap gap-2">
          @if (can('LON.WORDING.EDIT')) { <button class="btn" [disabled]="busy()" (click)="save()">Save the wording</button><button class="btn-light" [disabled]="busy() || !custom()" (click)="reset()">Go back to the standard wording</button> }
          <span class="self-center text-sm text-slate-500">{{ custom() ? 'Your own wording is in use.' : 'The standard wording is in use.' }}</span>
        </div>
        <h2 class="mt-5">Words that are filled in</h2>
        <p class="text-sm text-slate-500">@for (p of placeholders(); track p) { <code class="mr-2 inline-block rounded bg-slate-100 px-1 dark:bg-slate-800">{{ '{{' + p + '}}' }}</code> }</p>
        <p class="mt-2 text-sm text-slate-500"><b>security</b>, <b>guarantors</b>, <b>schedule</b> and <b>signatures</b> make lists and tables, so put each on a line of its own.</p>
      </section>
    </div>
  `,
})
export class AgreementWording implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly custom = signal(false);
  readonly placeholders = signal<string[]>([]);
  readonly busy = signal(false);
  body = '';

  ngOnInit(): void {
    void this.load();
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  private async load(): Promise<void> {
    try {
      const w = await firstValueFrom(this.http.get<{ body: string; custom: boolean; placeholders: string[] }>('/api/lending/agreement-wording'));
      this.body = w.body;
      this.custom.set(w.custom);
      this.placeholders.set(w.placeholders);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async save(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.put('/api/lending/agreement-wording', { body: this.body }));
      this.toast.success('Saved');
      await this.load();
    });
  }

  async reset(): Promise<void> {
    if (!confirm('Replace your wording with the standard wording?')) return;
    await this.run(async () => {
      await firstValueFrom(this.http.delete('/api/lending/agreement-wording'));
      await this.load();
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
