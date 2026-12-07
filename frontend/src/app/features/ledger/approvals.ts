import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';

interface Pending { id: number; documentId: number; title: string; amount: number; rule: string; level: number; submittedBy: string; submittedAt: string; canDecide: boolean; route: string }

@Component({
  imports: [DatePipe, DecimalPipe, FormsModule, RouterLink, Pager],
  template: `
    <h1 class="text-2xl font-bold">My approvals</h1>
    <p class="mb-4 text-slate-500">Documents waiting for approval</p>
    <input class="input mb-3 max-w-md" placeholder="Search" aria-label="Search approvals" [ngModel]="query" (ngModelChange)="query = $event; page.set(0); load()" />
    <div class="space-y-3">
      @for (p of rows(); track p.id) {
        <div class="card flex flex-wrap items-center gap-4">
          <div class="mr-auto min-w-60">
            <a class="font-semibold hover:underline" [routerLink]="p.route" [queryParams]="{ id: p.documentId }">{{ p.title }}</a>
            <div class="text-slate-500">{{ p.rule }} · level {{ p.level }} · from {{ p.submittedBy }} on {{ p.submittedAt | date: 'dd MMM, HH:mm' }}</div>
          </div>
          <div class="text-lg font-bold tabular-nums">{{ p.amount | number: '1.2-2' }}</div>
          @if (p.canDecide) {
            <input class="input !w-56" placeholder="Comment" [attr.aria-label]="'Comment for ' + p.title" [(ngModel)]="comments[p.id]" />
            <button class="btn" (click)="decide(p, true)">Approve</button>
            <button class="btn-light !text-red-600" (click)="decide(p, false)">Reject</button>
          } @else {
            <span class="badge badge-amber">Waiting for another approver</span>
          }
        </div>
      } @empty {
        <div class="card py-12 text-center text-slate-400">Nothing is waiting for approval.</div>
      }
    </div>
    <app-pager class="mt-3 block" [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" />
  `,
})
export class Approvals implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly rows = signal<Pending[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(inject(Session).pageSize);
  comments: Record<number, string> = {};
  query = '';

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    try {
      const result = await firstValueFrom(this.http.get<{ items: Pending[]; total: number }>('/api/approvals', { params: { q: this.query, page: this.page(), size: this.size() } }));
      this.rows.set(result.items);
      this.total.set(result.total);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async decide(p: Pending, approve: boolean): Promise<void> {
    try {
      await firstValueFrom(this.http.post(`/api/approvals/${p.id}`, { approve, comment: this.comments[p.id] ?? '' }));
      this.toast.success(approve ? 'Approved' : 'Rejected');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
