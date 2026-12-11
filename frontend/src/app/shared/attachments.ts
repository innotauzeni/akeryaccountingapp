import { HttpClient } from '@angular/common/http';
import { Component, inject, input, OnChanges, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../core/session';
import { Toast } from './toast';

export interface StoredFile { id: number; fileName: string; contentType: string; size: number; purpose: string; branch: string | null; uploadedBy: string; uploadedAt: string }

export const sizeText = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : bytes < 1073741824 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1073741824).toFixed(2)} GB`;

/** Downloads through the API, so the sign-in is sent with the request. */
export async function saveFile(http: HttpClient, id: number, name: string): Promise<void> {
  const blob = await firstValueFrom(http.get(`/api/files/${id}/download`, { responseType: 'blob' }));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Documents kept against one record, such as a signed contract on an invoice. They are stored in the company's folder. */
@Component({
  selector: 'app-attachments',
  template: `
    <section class="section print:hidden">
      <h2>Documents</h2>
      @for (f of files(); track f.id) {
        <div class="flex items-center gap-3 border-b border-slate-100 py-1.5 dark:border-slate-800">
          <button class="mr-auto text-left underline" (click)="open(f)">{{ f.fileName }}</button>
          <span class="text-xs text-slate-500">{{ size(f.size) }} · {{ f.uploadedBy }} · {{ f.uploadedAt.slice(0, 10) }}</span>
          @if (session.can('SET.FILE.DELETE')) { <button class="btn-light !text-red-600" (click)="remove(f)">Delete</button> }
        </div>
      } @empty { <p class="text-slate-500">No documents attached.</p> }
      @if (session.can('SET.FILE.CREATE')) {
        <label class="btn-light mt-3 inline-block cursor-pointer">Attach a document
          <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.csv,.txt" (change)="upload($event)" />
        </label>
        <span class="ml-2 text-xs text-slate-500">PDF, pictures, Word, Excel, CSV or text</span>
      }
    </section>
  `,
})
export class Attachments implements OnChanges {
  readonly entityType = input.required<string>();
  readonly entityId = input.required<number>();
  readonly session = inject(Session);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly files = signal<StoredFile[]>([]);
  readonly size = sizeText;

  ngOnChanges(): void {
    this.load();
  }

  async load(): Promise<void> {
    if (!this.session.can('SET.FILE.VIEW')) { this.files.set([]); return; }
    try {
      const r = await firstValueFrom(this.http.get<{ items: StoredFile[] }>('/api/files', { params: { entityType: this.entityType(), entityId: this.entityId(), size: 100 } }));
      this.files.set(r.items);
    } catch (e) { this.toast.error(message(e)); }
  }

  async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) { return; }
    const form = new FormData();
    form.append('file', file);
    form.append('entityType', this.entityType());
    form.append('entityId', String(this.entityId()));
    try {
      await firstValueFrom(this.http.post('/api/files', form));
      this.toast.success('Document attached');
      await this.load();
    } catch (e) { this.toast.error(message(e)); }
    input.value = '';
  }

  async open(f: StoredFile): Promise<void> {
    try { await saveFile(this.http, f.id, f.fileName); } catch (e) { this.toast.error(message(e)); }
  }

  async remove(f: StoredFile): Promise<void> {
    if (!confirm(`Delete ${f.fileName}?`)) { return; }
    try {
      await firstValueFrom(this.http.delete(`/api/files/${f.id}`));
      await this.load();
    } catch (e) { this.toast.error(message(e)); }
  }
}
