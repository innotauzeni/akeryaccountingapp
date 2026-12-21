import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

/** How this company reaches its vending provider. The password is kept encrypted and is never shown again. */
@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Provider settings</h1><p class="text-slate-500">Your vending provider's address and login</p></div>
      @if (session.can('BIL.SERVICE.VIEW')) { <a class="btn-light" routerLink="/m/bill-services">Services and fees</a> }</div>
    @if (form(); as f) {
      <form class="card grid gap-3 sm:grid-cols-2" (ngSubmit)="save()">
        <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="enabled" [(ngModel)]="f.enabled" /> Bill payments are switched on</label>
        <label class="sm:col-span-2"><span class="label">The provider's address (the vend address they gave you)</span><input class="input" name="baseUrl" [(ngModel)]="f.baseUrl" placeholder="https://…/billpayments/vend" /></label>
        <label><span class="label">User name</span><input class="input" name="username" [(ngModel)]="f.username" autocomplete="off" /></label>
        <label><span class="label">Password {{ f.hasPassword ? '(saved: leave empty to keep it)' : '' }}</span><input class="input" type="password" name="password" [(ngModel)]="f.password" autocomplete="new-password" /></label>
        <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="demoMode" [(ngModel)]="f.demoMode" /> Demonstration mode (the provider's test system; nothing real is sold)</label>
        <label><span class="label">Vendor number for demonstration</span><input class="input" name="demoVendorNumber" [(ngModel)]="f.demoVendorNumber" /></label>
        <label><span class="label">Vendor number for real sales</span><input class="input" name="liveVendorNumber" [(ngModel)]="f.liveVendorNumber" /></label>
        <label><span class="label">Terminal id (if your provider gave one)</span><input class="input" name="terminalId" [(ngModel)]="f.terminalId" /></label>
        <label><span class="label">Aggregator (if your provider gave one)</span><input class="input" name="aggregator" [(ngModel)]="f.aggregator" /></label>
        <label><span class="label">Source mobile for airtime (the number airtime is sent from)</span><input class="input" name="sourceMobile" [(ngModel)]="f.sourceMobile" /></label>
        <label class="flex items-center gap-2 self-end"><input type="checkbox" name="smsToken" [(ngModel)]="f.smsToken" /> SMS the token to the customer when they give a phone number</label>
        <div class="flex flex-wrap gap-2 sm:col-span-2">@if (session.can('BIL.SETUP.EDIT')) { <button class="btn">Save</button><button type="button" class="btn-light" (click)="test()">Test the connection</button> }
          @if (result()) { <span class="self-center" [class.text-emerald-700]="result()!.ok" [class.text-red-700]="!result()!.ok">{{ result()!.message }}</span> }</div>
        <p class="text-xs text-slate-500 sm:col-span-2">Save first, then test. Keep your provider's password to yourself: it is stored encrypted and cannot be read back. The address must start with https://.</p>
      </form>
    }
  `,
})
export class Setup implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly form = signal<any>(null);
  readonly result = signal<{ ok: boolean; message: string } | null>(null);

  ngOnInit(): void {
    void this.run(async () => this.form.set({ ...(await firstValueFrom(this.http.get<any>('/api/bills/settings'))), password: '' }));
  }

  save(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.put('/api/bills/settings', this.form()));
      this.toast.success('Saved');
      this.form.set({ ...(await firstValueFrom(this.http.get<any>('/api/bills/settings'))), password: '' });
    });
  }

  test(): void {
    void this.run(async () => this.result.set(await firstValueFrom(this.http.post<{ ok: boolean; message: string }>('/api/bills/settings/test', {}))));
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
