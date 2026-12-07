import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { BADGE } from './common';

interface File_ {
  client: Record<string, any>;
  guarantors: { id: number; fullName: string; nationalId: string; phone: string; relationship: string }[];
  collateral: { id: number; collateralType: string; description: string; reference: string; value: number; currencyCode: string }[];
  documents: { id: number; documentType: string; fileName: string; sizeBytes: number; uploadedBy: string }[];
  loans: { id: number; number: string; currencyCode: string; amount: number; status: string }[];
}

/** One borrower: identity and KYC, documents, guarantors, collateral and their loans. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="user" [title]="id ? form['fullName'] : 'New loan client'" subtitle="Create the borrower record, then capture KYC documents, guarantors and collateral"
        back="/lending/clients" backLabel="Back to clients" />

      @if (file(); as f) {
        <section class="section flex flex-wrap items-center gap-3">
          <span class="badge" [class]="badge[f.client['status']]">{{ f.client['status'] }}</span>
          <span class="mr-auto text-slate-500">{{ f.client['code'] }} @if (f.client['statusNote']) { · {{ f.client['statusNote'] }} }</span>
          @if (canApprove) {
            @if (f.client['status'] !== 'APPROVED') { <button class="btn" (click)="decide('APPROVED')">Approve client</button> }
            @if (f.client['status'] === 'PENDING') { <button class="btn-light" (click)="decide('REJECTED')">Reject</button> }
            @if (f.client['status'] === 'APPROVED') { <button class="btn-light" (click)="decide('BLOCKED')">Block</button> }
          }
          @if (canLend && f.client['status'] === 'APPROVED') { <a class="btn-light" routerLink="/lending/applications/new" [queryParams]="{ client: id }">New application</a> }
        </section>
      }

      <form class="section" (ngSubmit)="save()">
        <h2>Identity</h2>
        <fieldset class="grid gap-4 md:grid-cols-3" [disabled]="!canSave">
          <label class="md:col-span-3"><span class="label">Full name *</span><input class="input" name="fullName" [(ngModel)]="form['fullName']" required maxlength="150" /></label>
          <label><span class="label">National ID / TIN</span><input class="input" name="nationalId" [(ngModel)]="form['nationalId']" maxlength="40" /></label>
          <label><span class="label">Date of birth</span><input type="date" class="input" name="dateOfBirth" [(ngModel)]="form['dateOfBirth']" /></label>
          <label><span class="label">Phone</span><input class="input" name="phone" [(ngModel)]="form['phone']" maxlength="30" /></label>
          <label><span class="label">Email</span><input type="email" class="input" name="email" [(ngModel)]="form['email']" maxlength="190" /></label>
          <label class="md:col-span-2"><span class="label">Address</span><input class="input" name="address" [(ngModel)]="form['address']" maxlength="250" /></label>
          <label><span class="label">City</span><input class="input" name="city" [(ngModel)]="form['city']" maxlength="80" /></label>
          <label><span class="label">Country</span><input class="input" name="country" [(ngModel)]="form['country']" maxlength="80" /></label>
          <label><span class="label">Next of kin</span><input class="input" name="nextOfKin" [(ngModel)]="form['nextOfKin']" maxlength="200" /></label>
          <label class="md:col-span-2"><span class="label">Employer or business</span><input class="input" name="employer" [(ngModel)]="form['employer']" maxlength="150" /></label>
          <label><span class="label">Monthly income</span><input type="number" min="0" step="any" class="input" name="monthlyIncome" [(ngModel)]="form['monthlyIncome']" /></label>
        </fieldset>
        @if (canSave) { <button class="btn mt-4" [disabled]="busy()">{{ id ? 'Save changes' : 'Start onboarding' }}</button> }
      </form>

      @if (file(); as f) {
        <section class="section">
          <h2>KYC documents</h2>
          @for (d of f.documents; track d.id) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <div class="mr-auto"><div class="font-medium">{{ d.documentType }}</div><div class="text-xs text-slate-400">{{ d.fileName }} · {{ d.sizeBytes / 1024 | number: '1.0-0' }} KB · {{ d.uploadedBy }}</div></div>
              <button class="action" (click)="download(d.id, d.fileName)" aria-label="Download"><app-icon name="download" /></button>
              @if (canEdit) { <button class="action" (click)="remove('documents', d.id)" aria-label="Remove document"><app-icon name="trash" /></button> }
            </div>
          } @empty { <p class="text-slate-500">No documents yet.</p> }
          @if (canEdit) {
            <div class="mt-3 flex flex-wrap items-end gap-2">
              <label><span class="label">Document</span>
                <select class="input" name="documentType" [(ngModel)]="documentType">
                  <option>National ID</option><option>Proof of residence</option><option>Payslip</option><option>Bank statement</option><option>Collateral papers</option><option>Other</option>
                </select></label>
              <label><span class="label">PDF, JPG or PNG up to 5 MB</span><input type="file" class="input" accept=".pdf,.jpg,.jpeg,.png" (change)="upload($any($event.target))" aria-label="Choose file" /></label>
            </div>
          }
        </section>

        <section class="section">
          <h2>Guarantors</h2>
          @for (g of f.guarantors; track g.id) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <div class="mr-auto"><div class="font-medium">{{ g.fullName }}</div><div class="text-xs text-slate-400">{{ g.relationship }} {{ g.nationalId }} {{ g.phone }}</div></div>
              @if (canEdit) { <button class="action" (click)="remove('guarantors', g.id)" aria-label="Remove guarantor"><app-icon name="trash" /></button> }
            </div>
          } @empty { <p class="text-slate-500">No guarantors.</p> }
          @if (canEdit) {
            <form class="mt-3 grid items-end gap-2 md:grid-cols-5" (ngSubmit)="add('guarantors', guarantor)">
              <label><span class="label">Name *</span><input class="input" name="gName" [(ngModel)]="guarantor.fullName" required /></label>
              <label><span class="label">National ID</span><input class="input" name="gId" [(ngModel)]="guarantor.nationalId" /></label>
              <label><span class="label">Phone</span><input class="input" name="gPhone" [(ngModel)]="guarantor.phone" /></label>
              <label><span class="label">Relationship</span><input class="input" name="gRelationship" [(ngModel)]="guarantor.relationship" /></label>
              <button class="btn-light">Add guarantor</button>
            </form>
          }
        </section>

        <section class="section">
          <h2>Collateral</h2>
          @for (c of f.collateral; track c.id) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <div class="mr-auto"><div class="font-medium">{{ c.collateralType }}: {{ c.description }}</div><div class="text-xs text-slate-400">{{ c.reference }}</div></div>
              <b>{{ c.currencyCode }} {{ c.value | number: '1.2-2' }}</b>
              @if (canEdit) { <button class="action" (click)="remove('collateral', c.id)" aria-label="Remove collateral"><app-icon name="trash" /></button> }
            </div>
          } @empty { <p class="text-slate-500">No collateral.</p> }
          @if (canEdit) {
            <form class="mt-3 grid items-end gap-2 md:grid-cols-6" (ngSubmit)="add('collateral', collateral)">
              <label><span class="label">Type *</span><input class="input" name="cType" [(ngModel)]="collateral.collateralType" required placeholder="Vehicle, house…" /></label>
              <label class="md:col-span-2"><span class="label">Description *</span><input class="input" name="cDescription" [(ngModel)]="collateral.description" required /></label>
              <label><span class="label">Value *</span><input type="number" min="0" step="any" class="input" name="cValue" [(ngModel)]="collateral.value" required /></label>
              <label><span class="label">Currency</span><input class="input uppercase" maxlength="3" name="cCurrency" [(ngModel)]="collateral.currencyCode" required /></label>
              <button class="btn-light">Add collateral</button>
            </form>
          }
        </section>

        @if (f.loans.length) {
          <section class="section">
            <h2>Loans</h2>
            @for (l of f.loans; track l.id) {
              <a class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800" [routerLink]="['/lending/applications', l.id]">
                <span class="mr-auto font-medium">{{ l.number }}</span><span>{{ l.currencyCode }} {{ l.amount | number: '1.2-2' }}</span><span class="badge" [class]="badge[l.status]">{{ l.status }}</span>
              </a>
            }
          </section>
        }
      }
    </div>
  `,
})
export class LoanClientFile implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);
  private readonly session = inject(Session);

  readonly badge = BADGE;
  readonly canEdit = this.session.can('LON.CLIENT.EDIT');
  readonly canApprove = this.session.can('LON.CLIENT.APPROVE');
  readonly canLend = this.session.can('LON.APPLICATION.CREATE');
  readonly file = signal<File_ | null>(null);
  readonly busy = signal(false);
  id = 0;
  canSave = false;
  form: Record<string, any> = {};
  documentType = 'National ID';
  guarantor = { fullName: '', nationalId: '', phone: '', relationship: '' };
  collateral = { collateralType: '', description: '', value: null as number | null, currencyCode: 'USD' };

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(p => {
      this.id = Number(p.get('id')) || 0;
      this.canSave = this.id ? this.canEdit : this.session.can('LON.CLIENT.CREATE');
      this.load();
    });
  }

  save(): Promise<void> {
    // Empty boxes are sent as nothing rather than as blank text.
    const body = Object.fromEntries(Object.entries(this.form).map(([k, v]) => [k, v === '' ? null : v]));
    return this.run(async () => {
      if (this.id) {
        await firstValueFrom(this.http.put(`/api/lending/clients/${this.id}`, body));
        this.toast.success('Saved');
        await this.load();
      } else {
        const { id } = await firstValueFrom(this.http.post<{ id: number }>('/api/lending/clients', body));
        this.toast.success('Client created. Add their documents, then approve');
        await this.router.navigate(['/lending/clients', id]);
      }
    });
  }

  decide(status: string): Promise<void> | void {
    const note = status === 'APPROVED' ? '' : prompt('Reason');
    if (note === null) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/clients/${this.id}/decision`, { status, note }));
      await this.load();
    });
  }

  add(part: 'guarantors' | 'collateral', body: object): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/clients/${this.id}/${part}`, body));
      this.guarantor = { fullName: '', nationalId: '', phone: '', relationship: '' };
      this.collateral = { collateralType: '', description: '', value: null, currencyCode: this.collateral.currencyCode };
      await this.load();
    });
  }

  remove(part: string, partId: number): Promise<void> | void {
    if (!confirm('Remove this?')) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/lending/clients/${this.id}/${part}/${partId}`));
      await this.load();
    });
  }

  upload(input: HTMLInputElement): Promise<void> | void {
    const file = input.files?.[0];
    if (!file) return;
    const body = new FormData();
    body.append('documentType', this.documentType);
    body.append('file', file);
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/clients/${this.id}/documents`, body));
      input.value = '';
      this.toast.success('Uploaded');
      await this.load();
    });
  }

  download(documentId: number, name: string): Promise<void> {
    return this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/lending/clients/${this.id}/documents/${documentId}`, { responseType: 'blob' }));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = name;
      link.click();
      URL.revokeObjectURL(link.href);
    });
  }

  private async load(): Promise<void> {
    if (!this.id) {
      this.file.set(null);
      this.form = {};
      return;
    }
    try {
      const file = await firstValueFrom(this.http.get<File_>(`/api/lending/clients/${this.id}`));
      const { fullName, phone, email, address, city, country, nationalId, dateOfBirth, employer, monthlyIncome, nextOfKin } = file.client;
      this.form = { fullName, phone, email, address, city, country, nationalId, dateOfBirth, employer, monthlyIncome, nextOfKin };
      this.file.set(file);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
