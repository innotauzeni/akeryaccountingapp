import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { saveFile, sizeText, StoredFile } from '../../shared/attachments';
import { Toast } from '../../shared/toast';

interface Item extends StoredFile { entityType: string | null; entityId: number | null; branchId: number | null }
interface Usage { companyBytes: number; organisationBytes: number; includedGb: number | null; capGb: number | null; byBranch: { branchId: number | null; branch: string; files: number; bytes: number }[] }

@Component({
  imports: [FormsModule, FormHead, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="box" title="Documents" subtitle="Files kept in this company's folder, with a folder for each branch" />
      @if (usage(); as u) {
        <section class="section">
          <h2>Space used</h2>
          <p>This company: <b>{{ size(u.companyBytes) }}</b>. Whole organisation: <b>{{ size(u.organisationBytes) }}</b>
            @if (u.includedGb !== null) { of <b>{{ u.includedGb | number: '1.0-2' }} GB</b> included in your plan; space beyond that is charged. }
            @if (u.capGb !== null) { <span class="badge badge-amber ml-1">Limit {{ u.capGb | number: '1.0-2' }} GB</span> }</p>
          <div class="mt-2 grid gap-2 sm:grid-cols-3">
            @for (b of u.byBranch; track b.branch) {
              <button class="card text-left" [class.ring-2]="branchId === b.branchId && branchId !== null" (click)="pick(b.branchId)"><b>{{ b.branch }}</b><br /><span class="text-slate-500">{{ b.files }} files · {{ size(b.bytes) }}</span></button>
            } @empty { <p class="text-slate-500">Nothing stored yet.</p> }
          </div>
        </section>
      }
      <section class="section">
        <div class="mb-3 flex flex-wrap items-end gap-3">
          <label><span class="label">Search</span><input class="input" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" placeholder="File name" /></label>
          @if (branchId !== null) { <button class="btn-light" (click)="pick(null)">Show all branches</button> }
          @if (session.can('SET.FILE.CREATE')) {
            <label class="btn ml-auto cursor-pointer">Upload a document
              <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.csv,.txt" (change)="upload($event)" />
            </label>
          }
        </div>
        <div class="overflow-x-auto"><table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-3">File</th><th class="p-3">Belongs to</th><th class="p-3">Branch</th><th class="p-3 text-right">Size</th><th class="p-3">Uploaded</th><th class="p-3"></th></tr></thead>
          <tbody>
            @for (f of rows(); track f.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                <td class="p-3"><button class="underline" (click)="open(f)">{{ f.fileName }}</button></td>
                <td class="p-3 text-slate-500">{{ f.entityType ? f.entityType.replace('_', ' ').toLowerCase() + ' #' + f.entityId : f.purpose.toLowerCase().replace('_', ' ') }}</td>
                <td class="p-3">{{ f.branch ?? 'Company-wide' }}</td>
                <td class="p-3 text-right">{{ size(f.size) }}</td>
                <td class="p-3">{{ f.uploadedAt.slice(0, 10) }} · {{ f.uploadedBy }}</td>
                <td class="p-3 text-right">@if (session.can('SET.FILE.DELETE')) { <button class="btn-light !text-red-600" (click)="remove(f)">Delete</button> }</td>
              </tr>
            } @empty { <tr><td class="p-3 text-slate-500" colspan="6">No documents yet.</td></tr> }
          </tbody>
        </table></div>
        <div class="mt-3 flex items-center gap-3 text-slate-500">
          <span class="mr-auto">{{ total() }} files</span>
          <button class="btn-light" [disabled]="page() === 0" (click)="page.set(page() - 1); load()">Previous</button>
          <button class="btn-light" [disabled]="(page() + 1) * 25 >= total()" (click)="page.set(page() + 1); load()">Next</button>
        </div>
      </section>
    </div>
  `,
})
export class Documents implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly rows = signal<Item[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly usage = signal<Usage | null>(null);
  readonly size = sizeText;
  q = '';
  branchId: number | null = null;

  ngOnInit(): void {
    this.load();
  }

  pick(id: number | null): void {
    this.branchId = id;
    this.page.set(0);
    this.load();
  }

  async load(): Promise<void> {
    try {
      const params: Record<string, string | number> = { page: this.page(), size: 25 };
      if (this.q) { params['q'] = this.q; }
      if (this.branchId !== null) { params['branchId'] = this.branchId; }
      const r = await firstValueFrom(this.http.get<{ items: Item[]; total: number }>('/api/files', { params }));
      this.rows.set(r.items);
      this.total.set(r.total);
      this.usage.set(await firstValueFrom(this.http.get<Usage>('/api/files/usage')));
    } catch (e) { this.toast.error(message(e)); }
  }

  async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) { return; }
    const form = new FormData();
    form.append('file', file);
    try {
      await firstValueFrom(this.http.post('/api/files', form));
      this.toast.success('Document uploaded');
      await this.load();
    } catch (e) { this.toast.error(message(e)); }
    input.value = '';
  }

  async open(f: Item): Promise<void> {
    try { await saveFile(this.http, f.id, f.fileName); } catch (e) { this.toast.error(message(e)); }
  }

  async remove(f: Item): Promise<void> {
    if (!confirm(`Delete ${f.fileName}? This cannot be undone.`)) { return; }
    try {
      await firstValueFrom(this.http.delete(`/api/files/${f.id}`));
      await this.load();
    } catch (e) { this.toast.error(message(e)); }
  }
}
