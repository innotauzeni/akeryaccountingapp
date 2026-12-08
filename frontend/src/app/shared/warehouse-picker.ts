import { HttpClient } from '@angular/common/http';
import { Component, inject, input, model, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

/** Chooses where goods come from or go to. Shows nothing when the branch has no warehouses. */
@Component({
  selector: 'app-warehouse-picker',
  imports: [FormsModule],
  template: `
    @if (choices().length) {
      <label class="block"><span class="label">{{ label() }}</span>
        <select class="input" aria-label="Warehouse" [ngModel]="value() ?? null" (ngModelChange)="value.set($event)">
          <option [ngValue]="null">Main store</option>
          @for (w of choices(); track w.id) { <option [ngValue]="w.id">{{ w.name }}</option> }
        </select></label>
    }
  `,
})
export class WarehousePicker implements OnInit {
  private readonly http = inject(HttpClient);
  readonly label = input('Warehouse');
  readonly value = model<number | null | undefined>(null);
  readonly choices = signal<{ id: number; name: string }[]>([]);

  async ngOnInit(): Promise<void> {
    try {
      this.choices.set(await firstValueFrom(this.http.get<{ id: number; name: string }[]>('/api/warehouses/choices')));
    } catch {
      // Without warehouses everything goes through the main store.
    }
  }
}
