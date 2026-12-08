import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { OrgField, OrgKind, SECTIONS } from './sections';

/** A company or branch at a glance. */
@Component({
  imports: [DatePipe, RouterLink, Icon],
  template: `
    @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
    @if (record(); as r) {
      <div class="mx-auto max-w-5xl space-y-4">
        <div class="section flex flex-wrap items-start gap-5">
          <div class="text-center">
            <div class="flex h-28 w-28 items-center justify-center overflow-hidden rounded-2xl text-4xl font-bold text-white shadow-md"
              [style.background]="logo() ? '#fff' : 'linear-gradient(135deg, var(--sidebar), var(--sidebar-end))'">
              @if (logo()) { <img [src]="logo()" alt="Logo" class="max-h-full max-w-full" /> } @else { {{ r['name'].charAt(0) }} }
            </div>
            @if (canUpload()) {
              <label class="btn-light mt-2 text-xs">Upload logo<input type="file" class="sr-only" accept="image/png,image/jpeg,image/webp" (change)="upload($event)" /></label>
              <span class="hint">Up to 500 KB</span>
            }
          </div>
          <div class="min-w-60 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-3xl font-bold">{{ r['name'] }}</h1>
              <span class="badge" [class]="r['active'] ? 'badge-green' : 'badge-red'">{{ r['active'] ? 'Active' : 'Inactive' }}</span>
              @if (current()) { <span class="badge badge-amber">You are working here</span> }
              @if (r['headOffice']) { <span class="badge badge-amber">Head office</span> }
            </div>
            @if (r['tradingName']) { <p class="mt-1 italic text-slate-500">Trading as {{ r['tradingName'] }}</p> }
            @if (r['address']) { <p class="mt-2 whitespace-pre-line text-slate-600 dark:text-slate-300">{{ r['address'] }}</p> }
            <p class="mt-2 text-xs text-slate-400">Code {{ r['code'] }}@if (r['baseCurrency']) { · {{ r['baseCurrency'] }} books} · added {{ r['createdAt'] | date: 'dd MMM yyyy' }}</p>
          </div>
          <div class="flex gap-2">
            <a [routerLink]="'/m/' + kind" class="btn-light">← Back</a>
            @if (editable()) { <a [routerLink]="'edit'" class="btn"><app-icon name="pencil" /> Edit {{ kind === 'companies' ? 'company' : 'branch' }}</a> }
            @else if (kind === 'companies' && !current() && mine()) { <button class="btn" (click)="session.switchTo(r['id'], null)"><app-icon name="enter" /> Work in this company</button> }
          </div>
        </div>

        <div class="grid items-start gap-4 lg:grid-cols-2">
          @for (s of cards; track s.title) {
            <section class="section">
              <h2 class="flex items-center gap-2"><app-icon [name]="s.icon" class="text-[var(--primary)]" /> {{ s.title }}</h2>
              <dl class="space-y-3">
                @for (f of s.fields; track f.key) {
                  <div class="flex justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800">
                    <dt class="text-slate-500">{{ f.label }}</dt>
                    <dd class="text-right font-medium break-all">
                      @if (!r[f.key]) { <span class="text-slate-300 dark:text-slate-600">Not recorded</span> }
                      @else if (f.type === 'date') {
                        {{ r[f.key] | date: 'dd MMM yyyy' }}
                        @if (r[f.key] < today) { <span class="badge badge-red">Expired</span> }
                      } @else { {{ r[f.key] }} }
                    </dd>
                  </div>
                }
              </dl>
            </section>
          }
        </div>

        @if (kind === 'companies' && current()) {
          <section class="section">
            <h2 class="flex items-center gap-2"><app-icon name="folder" class="text-[var(--primary)]" /> Branches ({{ branches().length }})</h2>
            <div class="grid gap-3 sm:grid-cols-2">
              @for (b of branches(); track b['id']) {
                <a [routerLink]="session.can('ORG.BRANCH.VIEW') ? ['/branches', b['id']] : null"
                  class="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3 transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  <span><span class="font-medium">{{ b['name'] }}</span><span class="block text-xs text-slate-400">{{ b['headOffice'] ? 'Head office' : b['address'] }}</span></span>
                  <span class="badge" [class]="b['active'] ? 'badge-green' : 'badge-red'">{{ b['active'] ? 'Active' : 'Inactive' }}</span>
                </a>
              }
            </div>
          </section>
        }
      </div>
    }
  `,
})
export class OrganisationProfile implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(Toast);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(Session);

  readonly kind: OrgKind = this.route.snapshot.data['kind'];
  /** The basics are in the heading; the cards show the rest. */
  readonly cards = SECTIONS[this.kind].slice(1).map(s => ({ ...s, fields: s.fields as OrgField[] }));
  readonly today = new Date().toISOString().slice(0, 10);
  readonly record = signal<Record<string, any> | null>(null);
  readonly branches = signal<Record<string, any>[]>([]);
  readonly error = signal('');

  readonly current = computed(() => this.record()?.['id'] === (this.kind === 'companies' ? this.session.me()?.companyId : this.session.me()?.branchId));
  readonly mine = computed(() => this.session.me()?.companies.some(c => c.id === this.record()?.['id']));
  readonly editable = computed(() => this.session.can(this.kind === 'companies' ? 'ORG.COMPANY.EDIT' : 'ORG.BRANCH.EDIT')
    && (this.kind === 'branches' || this.current()));
  /** The logo is the company's own "brand.logo" setting. */
  readonly logo = computed(() => this.kind === 'companies' && this.current() ? this.session.me()?.settings['brand.logo'] ?? '' : '');
  readonly canUpload = computed(() => this.kind === 'companies' && this.current() && this.session.can('SET.GENERAL.EDIT'));

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(p => this.load(p.get('id')!));
  }

  private async load(id: string): Promise<void> {
    try {
      const found = await firstValueFrom(this.http.get<any>(`/api/${this.kind}/${id}`));
      this.record.set(this.kind === 'companies' ? found.company : found);
      this.branches.set(found.branches ?? []);
    } catch (e) {
      this.error.set(message(e));
    }
  }

  upload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 500 * 1024) {
      this.toast.error('The picture must be 500 KB or smaller');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await firstValueFrom(this.http.put('/api/settings/COMPANY', { 'brand.logo': reader.result }));
        await this.session.load();
        this.toast.success('Logo saved');
      } catch (e) {
        this.toast.error(message(e));
      }
    };
    reader.readAsDataURL(file);
  }
}
