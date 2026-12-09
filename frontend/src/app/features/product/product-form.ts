import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Choice { id: number; name: string }
interface Category extends Choice { parentId: number | null }
interface Options { categories: Category[]; units: Choice[]; taxes: Choice[]; accounts: Choice[] }

@Component({
  imports: [FormsModule, FormHead, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl">
      <app-form-head icon="box" [title]="id ? 'Edit product' : 'Create new product'" subtitle="Everything about the item, in one place"
        back="/m/products" backLabel="Back to products" />
      @if (options(); as o) {
        <form class="space-y-4" (ngSubmit)="save()">
          @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
          <fieldset class="section" [disabled]="!canSave">
            <h2>Basic information</h2>
            <div class="grid gap-4 md:grid-cols-3">
              <label><span class="label">Code (SKU)</span><input class="input" name="code" [(ngModel)]="form.code" maxlength="30" placeholder="Numbered automatically" /></label>
              <label class="md:col-span-2"><span class="label">Product name *</span><input class="input" name="name" [(ngModel)]="form.name" required maxlength="200" /></label>
              <label class="md:col-span-3"><span class="label">Description</span><textarea class="input" rows="3" name="description" [(ngModel)]="form.description" maxlength="500"></textarea></label>
            </div>
          </fieldset>

          <fieldset class="section" [disabled]="!canSave">
            <h2>Classification</h2>
            <div class="grid gap-4 md:grid-cols-4">
              <label><span class="label">Item type *</span>
                <select class="input" name="productType" [(ngModel)]="form.productType">
                  <option value="GOODS">Goods</option><option value="SERVICE">Service</option>
                </select></label>
              <label><span class="label">Category</span>
                <select class="input" name="category" [(ngModel)]="category" (ngModelChange)="subcategory = null">
                  <option [ngValue]="null">Select a category</option>
                  @for (c of children(null); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select></label>
              <label><span class="label">Subcategory</span>
                <select class="input" name="subcategory" [(ngModel)]="subcategory" [disabled]="!category">
                  <option [ngValue]="null">None</option>
                  @for (c of category ? children(category) : []; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select></label>
              <label><span class="label">Unit of measure</span>
                <select class="input" name="unitId" [(ngModel)]="form.unitId">
                  <option [ngValue]="null">—</option>
                  @for (u of o.units; track u.id) { <option [ngValue]="u.id">{{ u.name }}</option> }
                </select></label>
            </div>
          </fieldset>

          <fieldset class="section" [disabled]="!canSave">
            <h2>Tax &amp; compliance</h2>
            <div class="grid gap-4 md:grid-cols-3">
              <label><span class="label">Tax code</span>
                <select class="input" name="taxCodeId" [(ngModel)]="form.taxCodeId">
                  <option [ngValue]="null">— Select tax —</option>
                  @for (t of o.taxes; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }
                </select></label>
              <label><span class="label">HS code (4, 6 or 8 digits)</span><input class="input" name="hsCode" [(ngModel)]="form.hsCode" inputmode="numeric" maxlength="8" pattern="\\d{4}|\\d{6}|\\d{8}" /></label>
              <label><span class="label">Country of origin</span><input class="input" name="countryOfOrigin" [(ngModel)]="form.countryOfOrigin" maxlength="60" /></label>
            </div>
          </fieldset>

          <fieldset class="section" [disabled]="!canSave">
            <h2>Pricing &amp; accounts</h2>
            <div class="grid gap-4 md:grid-cols-2">
              <label><span class="label">Sales price *</span><input type="number" min="0" step="any" class="input" name="salesPrice" [(ngModel)]="form.salesPrice" required /></label>
              <label><span class="label">Purchase price *</span><input type="number" min="0" step="any" class="input" name="purchasePrice" [(ngModel)]="form.purchasePrice" required /></label>
              <label><span class="label">Sales account (empty = default)</span>
                <select class="input" name="salesAccountId" [(ngModel)]="form.salesAccountId">
                  <option [ngValue]="null">Default</option>
                  @for (a of o.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                </select></label>
              <label><span class="label">Purchase account (empty = default)</span>
                <select class="input" name="purchaseAccountId" [(ngModel)]="form.purchaseAccountId">
                  <option [ngValue]="null">Default</option>
                  @for (a of o.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                </select></label>
            </div>
          </fieldset>

          @if (form.productType === 'GOODS') {
            <fieldset class="section" [disabled]="!canSave">
              <h2>Stock</h2>
              <div class="grid items-end gap-4 md:grid-cols-2">
                <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="trackStock" [(ngModel)]="form.trackStock" /> Track stock quantities and cost</label>
                @if (form.trackStock) {
                  <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="trackBatches" [(ngModel)]="form.trackBatches" /> Keep stock by batch, with expiry dates (oldest-expiry first)</label>
                  <label><span class="label">Reorder level</span><input type="number" min="0" step="any" class="input" name="reorderLevel" [(ngModel)]="form.reorderLevel" /></label>
                }
              </div>
              <p class="hint">Stocked goods are added by receipts and bills and taken out by invoices. Enter what you already have under Stock Adjustments.</p>
            </fieldset>
          }

          <fieldset class="section" [disabled]="!canSave">
            <h2>Barcode &amp; status</h2>
            <div class="grid items-end gap-4 md:grid-cols-2">
              <label><span class="label">Barcode</span><input class="input" name="barcode" [(ngModel)]="form.barcode" maxlength="60" /></label>
              <label class="flex items-center gap-2 pb-2"><input type="checkbox" name="active" [(ngModel)]="form.active" /> Active</label>
            </div>
          </fieldset>

          <div class="flex justify-end gap-2">
            <a routerLink="/m/products" class="btn-light">Cancel</a>
            @if (canSave) { <button class="btn" [disabled]="busy()">{{ id ? 'Save changes' : 'Create product' }}</button> }
          </div>
        </form>
      }
    </div>
  `,
})
export class ProductForm implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id')) || 0;
  readonly canSave = this.session.can(this.id ? 'PRD.PRODUCT.EDIT' : 'PRD.PRODUCT.CREATE');
  readonly options = signal<Options | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  category: number | null = null;
  subcategory: number | null = null;
  form = {
    code: '', name: '', description: '', productType: 'GOODS', unitId: null as number | null, taxCodeId: null as number | null, hsCode: '', countryOfOrigin: '',
    salesPrice: 0, purchasePrice: 0, salesAccountId: null as number | null, purchaseAccountId: null as number | null, barcode: '', active: true,
    trackStock: false, reorderLevel: null as number | null, trackBatches: false,
  };

  async ngOnInit(): Promise<void> {
    try {
      const options = await firstValueFrom(this.http.get<Options>('/api/product-options'));
      if (this.id) {
        const product = await firstValueFrom(this.http.get<Record<string, any>>(`/api/products/${this.id}`));
        this.form = Object.fromEntries(Object.entries(this.form).map(([key, value]) => [key, product[key] ?? value])) as typeof this.form;
        const chosen = options.categories.find(c => c.id === product['categoryId']);
        this.category = chosen?.parentId ?? chosen?.id ?? null;
        this.subcategory = chosen?.parentId ? chosen.id : null;
      }
      this.options.set(options);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  children(parentId: number | null): Category[] {
    return (this.options()?.categories ?? []).filter(c => c.parentId === parentId);
  }

  async save(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    const body = { ...this.form, categoryId: this.subcategory ?? this.category };
    try {
      await firstValueFrom(this.id ? this.http.put(`/api/products/${this.id}`, body) : this.http.post('/api/products', body));
      this.toast.success('Product saved');
      await this.router.navigateByUrl('/m/products');
    } catch (e) {
      this.error.set(message(e));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      this.busy.set(false);
    }
  }
}
