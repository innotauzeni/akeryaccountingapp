import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Screen } from './base';
import { FieldDefinition } from './field-inputs';

const WHERE: Record<string, string> = { ORDER: 'Production orders', LOG: 'Production log entries', BATCH: 'Batches' };
const KIND: Record<string, string> = { TEXT: 'Text', NUMBER: 'Number', DATE: 'Date', LIST: 'List of choices' };

/** The extra information each company records on production: grade, moisture, assay, carcass weight and so on. */
@Component({
  imports: [FormsModule],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Production fields</h1>
      <p class="text-slate-500">Information your business records on production orders, log entries and batches, beyond quantities and costs</p></div></div>

    @if (can('MFG.FIELDS.CREATE')) {
      <form class="card mb-4 flex flex-wrap items-end gap-2" (ngSubmit)="add()">
        <label><span class="label">Record on</span><select class="input" name="applies" [(ngModel)]="form.appliesTo">@for (w of where; track w[0]) { <option [value]="w[0]">{{ w[1] }}</option> }</select></label>
        <label class="min-w-48 flex-1"><span class="label">Name (for example Grade g/t)</span><input class="input" name="label" [(ngModel)]="form.label" required maxlength="80" /></label>
        <label><span class="label">Kind</span><select class="input" name="type" [(ngModel)]="form.dataType">@for (k of kinds; track k[0]) { <option [value]="k[0]">{{ k[1] }}</option> }</select></label>
        @if (form.dataType === 'LIST') { <label class="min-w-48 flex-1"><span class="label">Choices, separated by commas</span><input class="input" name="options" [(ngModel)]="form.options" placeholder="North pit, South pit" /></label> }
        <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="required" [(ngModel)]="form.required" /> Must be filled in</label>
        <button class="btn" [disabled]="busy()">Add</button>
      </form>
    }

    @for (w of where; track w[0]) {
      <div class="card mb-3 !p-0">
        <h2 class="border-b border-slate-200 px-4 py-2 font-bold dark:border-slate-800">{{ w[1] }}</h2>
        @for (d of fieldsOf(w[0]); track d.id) {
          @if (editing()?.id === d.id) {
            <form class="flex flex-wrap items-end gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800" (ngSubmit)="save()">
              <label class="min-w-48 flex-1"><span class="label">Name</span><input class="input" name="elabel" [(ngModel)]="edit.label" required maxlength="80" /></label>
              @if (d.dataType === 'LIST') { <label class="min-w-48 flex-1"><span class="label">Choices, separated by commas</span><input class="input" name="eoptions" [(ngModel)]="edit.options" /></label> }
              <label><span class="label">Order</span><input type="number" min="0" class="input !w-24" name="eorder" [(ngModel)]="edit.sortOrder" /></label>
              <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="erequired" [(ngModel)]="edit.required" /> Must be filled in</label>
              <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="eactive" [(ngModel)]="edit.active" /> In use</label>
              <button type="button" class="btn-light" (click)="editing.set(null)">Cancel</button><button class="btn" [disabled]="busy()">Save</button>
            </form>
          } @else {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-2.5 last:border-0 dark:border-slate-800" [class.opacity-50]="!d.active">
              <span class="font-medium">{{ d.label }}</span><span class="badge">{{ kind(d.dataType) }}</span>
              @if (d.required) { <span class="badge badge-amber">Required</span> } @if (!d.active) { <span class="badge">Not in use</span> }
              @if (d.options) { <span class="mr-auto text-sm text-slate-500">{{ d.options.split('\n').join(', ') }}</span> } @else { <span class="mr-auto"></span> }
              @if (can('MFG.FIELDS.EDIT')) { <button class="btn-light !py-1" (click)="start(d)">Edit</button> }
            </div>
          }
        } @empty { <p class="px-4 py-4 text-slate-400">None yet</p> }
      </div>
    }
    <p class="text-sm text-slate-500">A field that is no longer wanted can be switched off with "In use"; values already recorded are kept. The kind of a field cannot be changed once it exists.</p>
  `,
})
export class ProductionFields extends Screen implements OnInit {
  readonly where = Object.entries(WHERE);
  readonly kinds = Object.entries(KIND);
  readonly all = signal<FieldDefinition[]>([]);
  readonly editing = signal<FieldDefinition | null>(null);
  form = { appliesTo: 'LOG', label: '', dataType: 'NUMBER', options: '', required: false };
  edit = { label: '', options: '', sortOrder: 0, required: false, active: true };

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    this.all.set(await this.get<FieldDefinition[]>('/api/production-fields?all=true'));
  }

  fieldsOf(entity: string): FieldDefinition[] {
    return this.all().filter(d => d.appliesTo === entity);
  }

  kind(type: string): string {
    return KIND[type] ?? type;
  }

  async add(): Promise<void> {
    if (await this.send('post', '/api/production-fields', { ...this.form, sortOrder: this.fieldsOf(this.form.appliesTo).length + 1 }, 'Field added')) this.form.label = '';
  }

  start(d: FieldDefinition): void {
    this.edit = { label: d.label, options: (d.options ?? '').split('\n').join(', '), sortOrder: d.sortOrder, required: d.required, active: d.active };
    this.editing.set(d);
  }

  async save(): Promise<void> {
    if (await this.send('put', `/api/production-fields/${this.editing()!.id}`, this.edit, 'Saved')) this.editing.set(null);
  }
}
