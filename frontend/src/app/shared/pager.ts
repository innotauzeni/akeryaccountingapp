import { Component, computed, input, model } from '@angular/core';

/** Page controls shared by list screens. */
@Component({
  selector: 'app-pager',
  template: `
    <div class="flex flex-wrap items-center gap-3 text-slate-500 print:hidden">
      <span class="mr-auto">{{ total() ? page() * size() + 1 : 0 }}–{{ last() }} of {{ total() }}</span>
      <select class="input !w-auto" aria-label="Rows per page" (change)="resize(+$any($event.target).value)">
        @for (n of sizes; track n) { <option [value]="n" [selected]="n === size()">{{ n }} per page</option> }
      </select>
      <button type="button" class="btn-light" [disabled]="page() === 0" (click)="page.set(page() - 1)">Previous</button>
      <button type="button" class="btn-light" [disabled]="last() >= total()" (click)="page.set(page() + 1)">Next</button>
    </div>
  `,
})
export class Pager {
  readonly total = input.required<number>();
  readonly page = model(0);
  readonly size = model(20);
  readonly sizes = [10, 20, 50, 100];
  readonly last = computed(() => Math.min((this.page() + 1) * this.size(), this.total()));

  resize(size: number): void {
    this.size.set(size);
    this.page.set(0);
  }
}
