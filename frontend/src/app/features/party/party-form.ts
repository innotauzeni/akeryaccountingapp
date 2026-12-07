import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

/** Customers and suppliers share this form. */
@Component({
  imports: [FormsModule, FormHead, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl">
      <app-form-head icon="users" [title]="(id ? 'Edit ' : 'New ') + one" subtitle="Leave the code empty to number automatically"
        [back]="'/m/' + kind" [backLabel]="'Back to ' + kind" />
      @if (ready()) {
        <form class="space-y-4" (ngSubmit)="save()">
          @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
          <fieldset class="section" [disabled]="!canSave">
            <h2>Basic information</h2>
            <div class="grid gap-4 md:grid-cols-3">
              <label><span class="label">Type</span><select class="input" name="customerType" [(ngModel)]="form.customerType"><option>Business</option><option>Individual</option></select></label>
              <label class="md:col-span-2"><span class="label">Name *</span><input class="input" name="name" [(ngModel)]="form.name" required maxlength="150" /></label>
              <label><span class="label">Code</span><input class="input" name="code" [(ngModel)]="form.code" maxlength="30" /></label>
              <label><span class="label">Trading as</span><input class="input" name="tradingAs" [(ngModel)]="form.tradingAs" maxlength="150" /></label>
              <label><span class="label">Industry</span><input class="input" name="industry" [(ngModel)]="form.industry" maxlength="80" /></label>
            </div>
          </fieldset>
          <fieldset class="section" [disabled]="!canSave">
            <h2>Primary contact</h2>
            <div class="grid gap-4 md:grid-cols-2">
              <label><span class="label">Contact name</span><input class="input" name="contactName" [(ngModel)]="form.contactName" maxlength="150" /></label>
              <label><span class="label">Title</span><input class="input" name="contactTitle" [(ngModel)]="form.contactTitle" maxlength="80" /></label>
              <label><span class="label">Phone</span><input class="input" name="phone" [(ngModel)]="form.phone" maxlength="40" /></label>
              <label><span class="label">Email</span><input type="email" class="input" name="email" [(ngModel)]="form.email" maxlength="190" /></label>
              <label class="md:col-span-2"><span class="label">Website</span><input class="input" name="website" [(ngModel)]="form.website" maxlength="190" /></label>
            </div>
          </fieldset>
          <fieldset class="section" [disabled]="!canSave">
            <h2>Address</h2>
            <div class="grid gap-4 md:grid-cols-4">
              <label class="md:col-span-4"><span class="label">Street address</span><input class="input" name="address" [(ngModel)]="form.address" maxlength="300" /></label>
              <label><span class="label">City</span><input class="input" name="city" [(ngModel)]="form.city" maxlength="80" /></label>
              <label><span class="label">State / province</span><input class="input" name="state" [(ngModel)]="form.state" maxlength="80" /></label>
              <label><span class="label">Postal code</span><input class="input" name="postalCode" [(ngModel)]="form.postalCode" maxlength="20" /></label>
              <label><span class="label">Country</span><input class="input" name="country" [(ngModel)]="form.country" maxlength="80" /></label>
            </div>
          </fieldset>
          <fieldset class="section" [disabled]="!canSave">
            <h2>Tax &amp; registration</h2>
            <div class="grid gap-4 md:grid-cols-4">
              <label><span class="label">TIN (10 digits for fiscal invoices)</span><input class="input" name="tin" [(ngModel)]="form.tin" maxlength="40" /></label>
              <label><span class="label">VAT number</span><input class="input" name="vatNumber" [(ngModel)]="form.vatNumber" maxlength="40" /></label>
              <label><span class="label">BP number</span><input class="input" name="bpNumber" [(ngModel)]="form.bpNumber" maxlength="40" /></label>
              <label><span class="label">Business registration no.</span><input class="input" name="registrationNumber" [(ngModel)]="form.registrationNumber" maxlength="40" /></label>
            </div>
          </fieldset>
          <fieldset class="section" [disabled]="!canSave">
            <h2>Trading terms</h2>
            <div class="grid items-end gap-4 md:grid-cols-4">
              <label><span class="label">Payment terms (days) *</span><input type="number" min="0" class="input" name="paymentTermsDays" [(ngModel)]="form.paymentTermsDays" required /></label>
              <label><span class="label">Credit limit (base currency)</span><input type="number" min="0" step="any" class="input" name="creditLimit" [(ngModel)]="form.creditLimit" /></label>
              <label><span class="label">Usual currency</span>
                <select class="input" name="currencyCode" [(ngModel)]="form.currencyCode">
                  <option [ngValue]="null">Company base</option>
                  @for (c of currencies(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select></label>
              <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="active" [(ngModel)]="form.active" /> Active</label>
            </div>
          </fieldset>
          <div class="flex justify-end gap-2">
            <a [routerLink]="'/m/' + kind" class="btn-light">Cancel</a>
            @if (canSave) { <button class="btn" [disabled]="busy()">Save {{ one }}</button> }
          </div>
        </form>
      }
    </div>
  `,
})
export class PartyForm implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  readonly kind: 'customers' | 'suppliers' = this.route.snapshot.data['kind'];
  readonly one = this.kind === 'customers' ? 'customer' : 'supplier';
  readonly id = Number(this.route.snapshot.paramMap.get('id')) || 0;
  readonly canSave = inject(Session).can(`${this.kind === 'customers' ? 'AR.CUSTOMER' : 'AP.SUPPLIER'}.${this.id ? 'EDIT' : 'CREATE'}`);
  readonly currencies = signal<{ id: string; name: string }[]>([]);
  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  form = {
    customerType: 'Business', name: '', code: '', tradingAs: '', industry: '', contactName: '', contactTitle: '', phone: '', email: '',
    website: '', address: '', city: '', state: '', postalCode: '', country: '', tin: '', vatNumber: '', bpNumber: '',
    registrationNumber: '', paymentTermsDays: 30, creditLimit: null as number | null, currencyCode: null as string | null, active: true,
  };

  async ngOnInit(): Promise<void> {
    try {
      this.currencies.set((await firstValueFrom(this.http.get<{ currencies: { id: string; name: string }[] }>('/api/trade-options'))).currencies);
      if (this.id) {
        const saved = (await firstValueFrom(this.http.get<{ party: Record<string, any> }>(`/api/${this.kind}/${this.id}/profile`))).party;
        this.form = Object.fromEntries(Object.entries(this.form).map(([key, value]) => [key, saved[key] ?? value])) as typeof this.form;
      }
      this.ready.set(true);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async save(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.id
        ? this.http.put(`/api/${this.kind}/${this.id}`, this.form)
        : this.http.post(`/api/${this.kind}`, this.form));
      this.toast.success('Saved');
      await this.router.navigateByUrl(`/m/${this.kind}`);
    } catch (e) {
      this.error.set(message(e));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      this.busy.set(false);
    }
  }
}
