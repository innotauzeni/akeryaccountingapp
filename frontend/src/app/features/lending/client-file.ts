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
import { BureauChecks, IdCheck } from './loan-bureau';

interface File_ {
  client: Record<string, any>;
  guarantors: { id: number; firstName: string; surname: string; fullName: string; nationalId: string; phone: string; address: string; relationship: string; verified: boolean; verifiedBy: string; verifiedOn: string; verifyMethod: string; verifyNote: string }[];
  nextOfKin: { id: number; firstName: string; surname: string; address: string; phone: string; nationalId: string; relationship: string }[];
  collateral: { id: number; collateralType: string; description: string; reference: string; value: number; currencyCode: string; discountPct: number; recoverable: number; ownerName: string; conditionNote: string; valuedOn: string }[];
  documents: { id: number; documentType: string; fileName: string; sizeBytes: number; uploadedBy: string }[];
  loans: { id: number; number: string; currencyCode: string; amount: number; status: string }[];
}

/** One borrower: identity and KYC, documents, guarantors, collateral and their loans. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe, RouterLink, IdCheck, BureauChecks],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="user" [title]="id ? form['fullName'] + (form['nickname'] ? ' (' + form['nickname'] + ')' : '') : 'New loan client'" subtitle="Create the borrower record, then capture KYC documents, guarantors and collateral"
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
          <label><span class="label">First name *</span><input class="input" name="firstName" [(ngModel)]="form['firstName']" required maxlength="80" /></label>
          <label><span class="label">Middle name</span><input class="input" name="middleName" [(ngModel)]="form['middleName']" maxlength="80" /></label>
          <label><span class="label">Last name *</span><input class="input" name="lastName" [(ngModel)]="form['lastName']" required maxlength="80" /></label>
          <label><span class="label">Nickname (what people call them)</span><input class="input" name="nickname" [(ngModel)]="form['nickname']" maxlength="80" /></label>
          <label><span class="label">National ID / TIN</span><input class="input" name="nationalId" [(ngModel)]="form['nationalId']" maxlength="40" /></label>
          <label><span class="label">Date of birth</span><input type="date" class="input" name="dateOfBirth" [(ngModel)]="form['dateOfBirth']" /></label>
          <label><span class="label">Phone</span><input class="input" name="phone" [(ngModel)]="form['phone']" maxlength="30" /></label>
          <label><span class="label">Email</span><input type="email" class="input" name="email" [(ngModel)]="form['email']" maxlength="190" /></label>
          <label class="md:col-span-2"><span class="label">Address</span><input class="input" name="address" [(ngModel)]="form['address']" maxlength="250" /></label>
          <label><span class="label">City</span><input class="input" name="city" [(ngModel)]="form['city']" maxlength="80" /></label>
          <label><span class="label">Country</span><input class="input" name="country" [(ngModel)]="form['country']" maxlength="80" /></label>
          @if (form['nextOfKin']) { <label><span class="label">Older note on next of kin</span><input class="input" name="nextOfKin" [(ngModel)]="form['nextOfKin']" maxlength="200" /></label> }
          <label class="md:col-span-2"><span class="label">Employer or business</span><input class="input" name="employer" [(ngModel)]="form['employer']" maxlength="150" /></label>
          <label><span class="label">Monthly income</span><input type="number" min="0" step="any" class="input" name="monthlyIncome" [(ngModel)]="form['monthlyIncome']" /></label>
        </fieldset>
        <app-id-check [nationalId]="form['nationalId']" [clientId]="id" />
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
          <h2>Next of kin</h2>
          @for (k of f.nextOfKin; track k.id) {
            <div class="flex items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <div class="mr-auto"><div class="font-medium">{{ k.firstName }} {{ k.surname }} <span class="text-slate-500">({{ k.relationship }})</span></div><div class="text-xs text-slate-500">ID {{ k.nationalId || '-' }} · {{ k.phone || '-' }} · {{ k.address || '-' }}</div></div>
              @if (canEdit) { <button class="action" (click)="editKin(k)" aria-label="Change next of kin"><app-icon name="pencil" /></button><button class="action" (click)="remove('next-of-kin', k.id)" aria-label="Remove next of kin"><app-icon name="trash" /></button> }
            </div>
          } @empty { <p class="text-slate-500">No next of kin recorded.</p> }
          @if (canEdit) {
            <form class="mt-3 grid items-end gap-2 md:grid-cols-4" (ngSubmit)="saveKin()">
              <label><span class="label">First name *</span><input class="input" name="kFirst" [(ngModel)]="kin.firstName" required maxlength="80" /></label>
              <label><span class="label">Surname *</span><input class="input" name="kSurname" [(ngModel)]="kin.surname" required maxlength="80" /></label>
              <label><span class="label">Relationship</span><input class="input" name="kRel" [(ngModel)]="kin.relationship" maxlength="60" placeholder="Wife, brother, mother…" /></label>
              <label><span class="label">National ID</span><input class="input" name="kId" [(ngModel)]="kin.nationalId" maxlength="40" /></label>
              <label><span class="label">Phone</span><input class="input" name="kPhone" [(ngModel)]="kin.phone" maxlength="30" /></label>
              <label class="md:col-span-2"><span class="label">Address</span><input class="input" name="kAddress" [(ngModel)]="kin.address" maxlength="250" /></label>
              <div class="flex gap-2"><button class="btn-light">{{ editingKin ? 'Save next of kin' : 'Add next of kin' }}</button>@if (editingKin) { <button type="button" class="btn-light" (click)="cancelKin()">Cancel</button> }</div>
            </form>
          }
        </section>

        <section class="section">
          <h2>Guarantors</h2>
          @for (g of f.guarantors; track g.id) {
            <div class="border-b border-slate-100 py-2 dark:border-slate-800">
              <div class="flex items-center gap-3">
                <div class="mr-auto"><div class="font-medium">{{ g.firstName }} {{ g.surname }} <span class="text-slate-500">({{ g.relationship }})</span></div><div class="text-xs text-slate-500">ID {{ g.nationalId || '-' }} · {{ g.phone || 'no phone' }} · {{ g.address || 'no address' }}</div></div>
                <span class="badge" [class.badge-green]="g.verified" [class.badge-amber]="!g.verified">{{ g.verified ? 'Checked ' + g.verifiedOn + ' by ' + g.verifiedBy + ' (' + g.verifyMethod + ')' : 'Not checked' }}</span>
                @if (canEdit) { <button class="btn-light !py-1" (click)="startCheck(g.id)">{{ g.verified ? 'Check again' : 'Check' }}</button><button class="action" (click)="editGuarantor(g)" aria-label="Change guarantor"><app-icon name="pencil" /></button><button class="action" (click)="remove('guarantors', g.id)" aria-label="Remove guarantor"><app-icon name="trash" /></button> }
              </div>
              @if (checking() === g.id) {
                <form class="mt-2 grid items-end gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-4 dark:border-slate-700" (ngSubmit)="verify(g.id)">
                  <p class="text-sm md:col-span-4">Ring or visit the guarantor and write down what they tell you, without looking at what is on file. All four must match.</p>
                  <label><span class="label">First name they give *</span><input class="input" name="vFirst" [(ngModel)]="check.firstName" required /></label>
                  <label><span class="label">Surname *</span><input class="input" name="vSurname" [(ngModel)]="check.surname" required /></label>
                  <label><span class="label">Address *</span><input class="input" name="vAddress" [(ngModel)]="check.address" required /></label>
                  <label><span class="label">Phone *</span><input class="input" name="vPhone" [(ngModel)]="check.phone" required /></label>
                  <label><span class="label">How was it checked? *</span><input class="input" name="vMethod" [(ngModel)]="check.method" required list="how-checked" /><datalist id="how-checked"><option value="Phoned"></option><option value="Visited home"></option><option value="Visited workplace"></option><option value="Met at the office"></option></datalist></label>
                  <label class="md:col-span-2"><span class="label">Note</span><input class="input" name="vNote" [(ngModel)]="check.note" maxlength="250" /></label>
                  <div class="flex gap-2"><button class="btn">Confirm the check</button><button type="button" class="btn-light" (click)="checking.set(null)">Cancel</button></div>
                </form>
              }
            </div>
          } @empty { <p class="text-slate-500">No guarantors.</p> }
          @if (canEdit) {
            <form class="mt-3 grid items-end gap-2 md:grid-cols-4" (ngSubmit)="saveGuarantor()">
              <label><span class="label">First name *</span><input class="input" name="gFirst" [(ngModel)]="guarantor.firstName" required maxlength="80" /></label>
              <label><span class="label">Surname *</span><input class="input" name="gSurname" [(ngModel)]="guarantor.surname" required maxlength="80" /></label>
              <label><span class="label">Relationship</span><input class="input" name="gRelationship" [(ngModel)]="guarantor.relationship" maxlength="60" /></label>
              <label><span class="label">National ID</span><input class="input" name="gId" [(ngModel)]="guarantor.nationalId" maxlength="40" /></label>
              <label><span class="label">Phone *</span><input class="input" name="gPhone" [(ngModel)]="guarantor.phone" maxlength="30" /></label>
              <label class="md:col-span-2"><span class="label">Address *</span><input class="input" name="gAddress" [(ngModel)]="guarantor.address" maxlength="250" /></label>
              <div class="flex gap-2"><button class="btn-light">{{ editingGuarantor ? 'Save guarantor' : 'Add guarantor' }}</button>@if (editingGuarantor) { <button type="button" class="btn-light" (click)="cancelGuarantor()">Cancel</button> }</div>
            </form>
          }
        </section>

        <section class="section">
          <h2>Collateral and what it would fetch</h2>
          @for (c of f.collateral; track c.id) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
              <div class="mr-auto"><div class="font-medium">{{ c.collateralType }}: {{ c.description }}</div><div class="text-xs text-slate-500">{{ c.reference }} {{ c.ownerName ? '· owner ' + c.ownerName : '' }} {{ c.conditionNote ? '· ' + c.conditionNote : '' }} · valued {{ c.valuedOn }}</div></div>
              <span class="text-sm text-slate-500">{{ c.currencyCode }} {{ c.value | number: '1.2-2' }} less {{ c.discountPct | number: '1.0-1' }}%</span><b>{{ c.recoverable | number: '1.2-2' }}</b>
              @if (canEdit) { <button class="action" (click)="remove('collateral', c.id)" aria-label="Remove collateral"><app-icon name="trash" /></button> }
            </div>
          } @empty { <p class="text-slate-500">No collateral.</p> }
          @if (canEdit) {
            <form class="mt-3 grid items-end gap-2 md:grid-cols-4" (ngSubmit)="add('collateral', collateral)">
              <label><span class="label">Kind *</span><select class="input" name="cType" [(ngModel)]="collateral.collateralType" (ngModelChange)="usualDiscount($event)" required>@for (x of types(); track x.id) { <option [value]="x.id">{{ x.name }}</option> }</select></label>
              <label class="md:col-span-2"><span class="label">Description *</span><input class="input" name="cDescription" [(ngModel)]="collateral.description" required placeholder="BMW 320i, white" /></label>
              <label><span class="label">Registration or serial</span><input class="input" name="cRef" [(ngModel)]="collateral.reference" maxlength="80" /></label>
              <label><span class="label">Market value *</span><input type="number" min="0" step="any" class="input" name="cValue" [(ngModel)]="collateral.value" required /></label>
              <label><span class="label">Currency</span><input class="input uppercase" maxlength="3" name="cCurrency" [(ngModel)]="collateral.currencyCode" required /></label>
              <label><span class="label">Discount % if sold in a hurry</span><input type="number" min="0" max="100" step="any" class="input" name="cDiscount" [(ngModel)]="collateral.discountPct" /></label>
              <label><span class="label">Owner</span><input class="input" name="cOwner" [(ngModel)]="collateral.ownerName" maxlength="150" /></label>
              <label class="md:col-span-3"><span class="label">Condition</span><input class="input" name="cCond" [(ngModel)]="collateral.conditionNote" maxlength="200" /></label>
              <button class="btn-light">Add collateral</button>
              <p class="hint md:col-span-4">The discount starts at the usual one for that kind of asset (set under Collateral Types and Discounts). What the lender could recover is the market value less the discount.</p>
            </form>
          }
        </section>

        <app-bureau-checks [clientId]="id" [nationalId]="form['nationalId']" />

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
  readonly checking = signal<number | null>(null);
  readonly types = signal<{ id: string; name: string; discountPct: number }[]>([]);
  editingGuarantor: number | null = null;
  editingKin: number | null = null;
  guarantor = { firstName: '', surname: '', nationalId: '', phone: '', address: '', relationship: '' };
  kin = { firstName: '', surname: '', nationalId: '', phone: '', address: '', relationship: '' };
  check = { method: 'Phoned', note: '', firstName: '', surname: '', address: '', phone: '' };
  collateral: any = { collateralType: '', description: '', reference: '', value: null as number | null, currencyCode: 'USD', discountPct: null as number | null, ownerName: '', conditionNote: '' };

  ngOnInit(): void {
    void firstValueFrom(this.http.get<{ id: string; name: string; discountPct: number }[]>('/api/lending/collateral-types/options')).then(t => {
      this.types.set(t);
      this.collateral.collateralType = t[0]?.id ?? '';
      this.collateral.discountPct = t[0]?.discountPct ?? null;
    }).catch(() => undefined);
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

  add(part: 'collateral', body: object): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/clients/${this.id}/${part}`, body));
      this.collateral = { ...this.collateral, description: '', reference: '', value: null, ownerName: '', conditionNote: '' };
      await this.load();
    });
  }

  usualDiscount(name: string): void {
    this.collateral.discountPct = this.types().find(t => t.id === name)?.discountPct ?? null;
  }

  saveGuarantor(): Promise<void> {
    return this.run(async () => {
      if (this.editingGuarantor) await firstValueFrom(this.http.put(`/api/lending/clients/${this.id}/guarantors/${this.editingGuarantor}`, this.guarantor));
      else await firstValueFrom(this.http.post(`/api/lending/clients/${this.id}/guarantors`, this.guarantor));
      this.cancelGuarantor();
      await this.load();
    });
  }

  editGuarantor(g: File_['guarantors'][number]): void {
    this.editingGuarantor = g.id;
    this.guarantor = { firstName: g.firstName, surname: g.surname, nationalId: g.nationalId ?? '', phone: g.phone ?? '', address: g.address ?? '', relationship: g.relationship ?? '' };
  }

  cancelGuarantor(): void {
    this.editingGuarantor = null;
    this.guarantor = { firstName: '', surname: '', nationalId: '', phone: '', address: '', relationship: '' };
  }

  startCheck(id: number): void {
    this.check = { method: 'Phoned', note: '', firstName: '', surname: '', address: '', phone: '' };
    this.checking.set(id);
  }

  verify(id: number): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/clients/${this.id}/guarantors/${id}/verify`, this.check));
      this.checking.set(null);
      this.toast.success('Guarantor checked');
      await this.load();
    });
  }

  saveKin(): Promise<void> {
    return this.run(async () => {
      if (this.editingKin) await firstValueFrom(this.http.put(`/api/lending/clients/${this.id}/next-of-kin/${this.editingKin}`, this.kin));
      else await firstValueFrom(this.http.post(`/api/lending/clients/${this.id}/next-of-kin`, this.kin));
      this.cancelKin();
      await this.load();
    });
  }

  editKin(k: File_['nextOfKin'][number]): void {
    this.editingKin = k.id;
    this.kin = { firstName: k.firstName, surname: k.surname, nationalId: k.nationalId ?? '', phone: k.phone ?? '', address: k.address ?? '', relationship: k.relationship ?? '' };
  }

  cancelKin(): void {
    this.editingKin = null;
    this.kin = { firstName: '', surname: '', nationalId: '', phone: '', address: '', relationship: '' };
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
      const { firstName, middleName, lastName, nickname, phone, email, address, city, country, nationalId, dateOfBirth, employer, monthlyIncome, nextOfKin } = file.client;
      this.form = { firstName, middleName, lastName, nickname, phone, email, address, city, country, nationalId, dateOfBirth, employer, monthlyIncome, nextOfKin, fullName: file.client['fullName'] };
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
