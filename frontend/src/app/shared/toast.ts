import { Component, inject, Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class Toast {
  readonly messages = signal<{ id: number; text: string; error: boolean }[]>([]);
  private next = 0;

  success(text: string): void {
    this.show(text, false);
  }

  error(text: string): void {
    this.show(text, true);
  }

  private show(text: string, error: boolean): void {
    const id = ++this.next;
    this.messages.update(all => [...all, { id, text, error }]);
    setTimeout(() => this.messages.update(all => all.filter(m => m.id !== id)), error ? 7000 : 3000);
  }
}

@Component({
  selector: 'app-toasts',
  template: `
    <div class="fixed right-4 bottom-4 z-50 space-y-2" role="status">
      @for (m of toast.messages(); track m.id) {
        <div class="rounded-lg px-4 py-3 text-white shadow-lg" [class]="m.error ? 'bg-red-600' : 'bg-emerald-600'">{{ m.text }}</div>
      }
    </div>
  `,
})
export class Toasts {
  readonly toast = inject(Toast);
}
