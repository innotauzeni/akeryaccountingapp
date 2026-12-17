import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Entry { action: string; detail: string | null; actor: string; ip: string | null; at: string; documentId: number; ref: string; title: string }

/** Who looked at, downloaded, changed, approved or signed what, and when. */
@Component({
  imports: [FormsModule, RouterLink, DatePipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Document audit trail</h1><p class="text-slate-500">The latest 300 actions</p></div><a class="btn-light" routerLink="/documents">Library</a></div>
    <form class="mb-3 flex flex-wrap gap-2" (ngSubmit)="load()">
      <input class="input !w-72" name="q" [(ngModel)]="q" placeholder="Document, reference or person" aria-label="Search" />
      <select class="input !w-44" name="action" [(ngModel)]="action" (change)="load()" aria-label="Action"><option value="">All actions</option>@for (a of actions; track a) { <option [value]="a">{{ a.toLowerCase().replace('_', ' ') }}</option> }</select>
      <button class="btn-light">Search</button>
    </form>
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left">
      <thead class="text-slate-500"><tr><th class="px-3 py-2">When</th><th class="px-3 py-2">Who</th><th class="px-3 py-2">Did</th><th class="px-3 py-2">Document</th><th class="px-3 py-2">Note</th><th class="px-3 py-2">From</th></tr></thead>
      <tbody>@for (e of rows(); track $index) {
        <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-1.5 whitespace-nowrap">{{ e.at + 'Z' | date: 'd MMM y, HH:mm' }}</td><td class="px-3 py-1.5">{{ e.actor }}</td>
          <td class="px-3 py-1.5">{{ e.action.toLowerCase().replace('_', ' ') }}</td><td class="px-3 py-1.5"><a class="underline" routerLink="/documents" [queryParams]="{ open: e.documentId }">{{ e.ref }} {{ e.title }}</a></td>
          <td class="px-3 py-1.5">{{ e.detail }}</td><td class="px-3 py-1.5 text-slate-500">{{ e.ip }}</td></tr>
      } @empty { <tr><td colspan="6" class="px-3 py-8 text-center text-slate-400">Nothing yet</td></tr> }</tbody>
    </table></div>
  `,
})
export class DocumentAudit implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly rows = signal<Entry[]>([]);
  readonly actions = ['UPLOAD', 'VIEW', 'DOWNLOAD', 'EDIT', 'NEW_VERSION', 'CHECKOUT', 'RELEASE', 'SUBMIT', 'REVIEW', 'APPROVE', 'SIGN', 'REJECT', 'ARCHIVE', 'DELETE'];
  q = '';
  action = '';

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    try {
      this.rows.set(await firstValueFrom(this.http.get<Entry[]>('/api/documents/audit', { params: { q: this.q, action: this.action } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
