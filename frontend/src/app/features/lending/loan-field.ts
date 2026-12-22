import { HttpClient } from '@angular/common/http';
import { Component, inject, Input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

/** Photographs taken by the loan officer on the visit: the business, the home, employees at work, bills being paid. */
@Component({
  selector: 'app-loan-field',
  imports: [FormsModule],
  template: `
    <p class="mb-3 text-sm text-slate-500">Take pictures of the business, the home, how the employees work and how bills are paid, so credit can see what the officer saw. On a phone, the camera opens.</p>
    @if (editable && session.can('LON.APPLICATION.EDIT')) {
      <form class="mb-4 grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-4 dark:border-slate-700" (ngSubmit)="upload()">
        <label><span class="label">What it shows</span><select class="input" name="cat" [(ngModel)]="category">@for (c of kinds(); track c.id) { <option [value]="c.name">{{ c.name }}</option> }</select></label>
        <label class="sm:col-span-2"><span class="label">Note (optional)</span><input class="input" name="cap" [(ngModel)]="caption" maxlength="200" placeholder="Front of the shop, stock on the shelves" /></label>
        <label><span class="label">Photo (JPG or PNG, up to 8 MB)</span><input type="file" class="input" name="file" accept="image/jpeg,image/png" capture="environment" (change)="pick($event)" /></label>
        <div class="sm:col-span-4"><button class="btn" [disabled]="busy() || !file">Add the photo</button></div>
      </form>
    }
    <div class="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
      @for (p of photos(); track p.id) {
        <figure class="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
          @if (urls()[p.id]; as u) { <img [src]="u" [alt]="p.category" class="h-40 w-full cursor-pointer object-cover" (click)="open(u)" /> } @else { <div class="h-40 bg-slate-100 dark:bg-slate-800"></div> }
          <figcaption class="p-2 text-xs"><b>{{ p.category }}</b>@if (p.caption) { : {{ p.caption }} }<br /><span class="text-slate-500">{{ p.takenBy }} · {{ p.takenAt }}</span>
            @if (editable && session.can('LON.APPLICATION.EDIT')) { <button type="button" class="ml-2 underline" (click)="remove(p.id)">Remove</button> }</figcaption>
        </figure>
      } @empty { <p class="text-sm text-slate-400 sm:col-span-4">No photographs yet.</p> }
    </div>
  `,
})
export class LoanField implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  @Input({ required: true }) id!: number;
  @Input() editable = true;
  readonly photos = signal<any[]>([]);
  readonly urls = signal<Record<number, string>>({});
  readonly kinds = signal<{ id: number; name: string }[]>([]);
  readonly busy = signal(false);
  category = '';
  caption = '';
  file: File | null = null;

  async ngOnInit(): Promise<void> {
    try {
      this.kinds.set(await firstValueFrom(this.http.get<any[]>('/api/lending/lists/photo/options')));
      this.category = this.kinds()[0]?.name ?? '';
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  pick(e: Event): void {
    this.file = (e.target as HTMLInputElement).files?.[0] ?? null;
  }

  async load(): Promise<void> {
    const list = await firstValueFrom(this.http.get<any[]>(`/api/lending/applications/${this.id}/photos`));
    this.photos.set(list);
    for (const p of list) {
      if (!this.urls()[p.id]) {
        const blob = await firstValueFrom(this.http.get(`/api/lending/photos/${p.id}`, { responseType: 'blob' }));
        this.urls.update(u => ({ ...u, [p.id]: URL.createObjectURL(blob) }));
      }
    }
  }

  open(url: string): void {
    window.open(url, '_blank');
  }

  async upload(): Promise<void> {
    if (!this.file) return;
    this.busy.set(true);
    try {
      const f = new FormData();
      f.set('category', this.category);
      f.set('caption', this.caption);
      f.set('file', this.file);
      await firstValueFrom(this.http.post(`/api/lending/applications/${this.id}/photos`, f));
      this.caption = '';
      this.file = null;
      await this.load();
      this.toast.success('Photo added');
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  async remove(photoId: number): Promise<void> {
    try {
      await firstValueFrom(this.http.delete(`/api/lending/applications/${this.id}/photos/${photoId}`));
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
