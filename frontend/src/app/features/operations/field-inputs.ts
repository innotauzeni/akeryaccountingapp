import { HttpClient } from '@angular/common/http';
import { Component, inject, input, model, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

export interface FieldDefinition { id: number; appliesTo: string; label: string; dataType: 'TEXT' | 'NUMBER' | 'DATE' | 'LIST'; options: string | null; required: boolean; active: boolean; sortOrder: number }

/** The fields the company defined for a kind of record, as inputs. Shows nothing when there are none. */
@Component({
  selector: 'app-field-inputs',
  imports: [FormsModule],
  template: `
    @for (d of defs(); track d.id) {
      <label class="min-w-44">
        <span class="label">{{ d.label }}@if (d.required) { <span class="text-red-600"> *</span> }</span>
        @switch (d.dataType) {
          @case ('LIST') {
            <select class="input" [name]="'field' + d.id" [attr.name]="'field' + d.id" [ngModel]="values()[d.id] ?? ''" (ngModelChange)="set(d.id, $event)" [required]="d.required">
              <option value="">Choose…</option>@for (o of choices(d); track o) { <option [value]="o">{{ o }}</option> }
            </select>
          }
          @case ('NUMBER') { <input type="number" step="any" class="input" [name]="'field' + d.id" [attr.name]="'field' + d.id" [ngModel]="values()[d.id] ?? ''" (ngModelChange)="set(d.id, $event)" [required]="d.required" /> }
          @case ('DATE') { <input type="date" class="input" [name]="'field' + d.id" [attr.name]="'field' + d.id" [ngModel]="values()[d.id] ?? ''" (ngModelChange)="set(d.id, $event)" [required]="d.required" /> }
          @default { <input class="input" maxlength="250" [name]="'field' + d.id" [attr.name]="'field' + d.id" [ngModel]="values()[d.id] ?? ''" (ngModelChange)="set(d.id, $event)" [required]="d.required" /> }
        }
      </label>
    }
  `,
  host: { class: 'contents' },
})
export class FieldInputs implements OnInit {
  private readonly http = inject(HttpClient);
  readonly entity = input.required<'ORDER' | 'LOG' | 'BATCH'>();
  readonly values = model<Record<string, string>>({});
  readonly defs = signal<FieldDefinition[]>([]);

  async ngOnInit(): Promise<void> {
    try {
      this.defs.set(await firstValueFrom(this.http.get<FieldDefinition[]>(`/api/production-fields?appliesTo=${this.entity()}`)));
    } catch {
      this.defs.set([]);
    }
  }

  choices(d: FieldDefinition): string[] {
    return (d.options ?? '').split('\n').filter(Boolean);
  }

  set(id: number, value: unknown): void {
    this.values.update(v => ({ ...v, [id]: value === null || value === undefined ? '' : String(value) }));
  }
}
