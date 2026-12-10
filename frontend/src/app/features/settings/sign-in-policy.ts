import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { Screen } from '../operations/base';

interface Person { id: number; fullName: string; email: string; twoStep: boolean }
interface Sso { configured: boolean; enabled: boolean; issuer: string; clientId: string; hasSecret: boolean; emailDomains: string; enforce: boolean; verifiedAt: string | null }
interface Policy { requireTwoStep: boolean; people: Person[]; sso: Sso; redirectUri: string }

/** How people of this organisation sign in: a code from a phone for everyone, and the company's own account. */
@Component({
  imports: [FormsModule, DatePipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Sign-in policy</h1>
      <p class="text-slate-500">How people of this organisation prove who they are</p></div></div>

    @if (data(); as p) {
      <div class="card mb-4 space-y-3">
        <div class="flex items-center gap-3">
          <h2 class="mr-auto font-bold">Two-step sign-in for everyone</h2>
          @if (can('SEC.POLICY.EDIT')) {
            <label class="flex items-center gap-2"><input type="checkbox" [ngModel]="p.requireTwoStep" (ngModelChange)="requireTwoStep($event)" name="require" /> Compulsory</label>
          }
        </div>
        <p class="text-slate-500">When compulsory, each person must set up a code from an authenticator app before they can use anything else. People who sign in through the company account are not asked again, because that sign-in has its own checks.
          {{ withoutIt() }} of {{ p.people.length }} people have not set it up yet.</p>
        <div class="max-h-64 overflow-auto">
          <table class="w-full text-left"><tbody>
            @for (person of p.people; track person.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1.5">{{ person.fullName }}</td><td class="text-slate-500">{{ person.email }}</td>
                <td class="text-right"><span class="badge" [class]="person.twoStep ? 'badge-green' : 'badge-amber'">{{ person.twoStep ? 'Set up' : 'Not yet' }}</span></td></tr>
            }
          </tbody></table>
        </div>
        <p class="text-sm text-slate-500">A person who loses their phone can be reset by an administrator on the Users page (the shield button).</p>
      </div>

      <form class="card space-y-3" (ngSubmit)="saveSso()">
        <h2 class="font-bold">Sign in with the company account (single sign-on)</h2>
        <p class="text-slate-500">Works with any provider that supports OpenID Connect, such as Microsoft Entra ID, Google Workspace or Okta. People must already be added here; signing in never creates anyone.</p>
        <div class="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
          <p class="font-semibold">1. In your identity provider, register an application and give it this redirect address:</p>
          <p class="font-mono select-all">{{ p.redirectUri }}</p>
          <p class="mt-1">2. It gives you a client id, a client secret and an issuer address. Enter them below.</p>
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          <label><span class="label">Issuer address</span><input class="input" name="issuer" [(ngModel)]="form.issuer" required placeholder="https://login.microsoftonline.com/your-tenant-id/v2.0" /></label>
          <label><span class="label">Client id</span><input class="input" name="clientId" [(ngModel)]="form.clientId" required /></label>
          <label><span class="label">Client secret {{ p.sso.hasSecret ? '(leave empty to keep the one saved)' : '' }}</span><input class="input" type="password" name="secret" [(ngModel)]="form.clientSecret" autocomplete="off" [required]="!p.sso.hasSecret" /></label>
          <label><span class="label">Email domains your people use</span><input class="input" name="domains" [(ngModel)]="form.emailDomains" required placeholder="company.co.zw" /></label>
        </div>
        <div class="flex flex-wrap items-center gap-6">
          <label class="flex items-center gap-2"><input type="checkbox" name="enabled" [(ngModel)]="form.enabled" /> Switched on</label>
          <label class="flex items-center gap-2" [class.opacity-50]="!p.sso.verifiedAt"><input type="checkbox" name="enforce" [(ngModel)]="form.enforce" [disabled]="!p.sso.verifiedAt" /> Compulsory (passwords no longer work)</label>
          @if (p.sso.verifiedAt) { <span class="badge badge-green">Worked on {{ p.sso.verifiedAt | date: 'dd MMM yyyy, HH:mm' }}</span> }
          @else { <span class="badge badge-amber">Not tried yet: sign in once with it to prove it works</span> }
        </div>
        <p class="text-sm text-slate-500">Compulsory can only be switched on after one person has signed in with it, so a wrong setting cannot lock everyone out. The system owner can always help if it does.</p>
        @if (can('SEC.POLICY.EDIT')) { <button class="btn" [disabled]="busy()">Save</button> }
      </form>
    }
  `,
})
export class SignInPolicy extends Screen implements OnInit {
  readonly data = signal<Policy | null>(null);
  form = { issuer: '', clientId: '', clientSecret: '', emailDomains: '', enabled: true, enforce: false };

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    const p = await this.get<Policy>('/api/security/policy');
    this.data.set(p);
    this.form = { issuer: p.sso.issuer, clientId: p.sso.clientId, clientSecret: '', emailDomains: p.sso.emailDomains, enabled: p.sso.configured ? p.sso.enabled : true, enforce: p.sso.enforce };
  }

  withoutIt(): number {
    return this.data()?.people.filter(p => !p.twoStep).length ?? 0;
  }

  async requireTwoStep(value: boolean): Promise<void> {
    if (value && !confirm(`Everyone will have to set up two-step sign-in before they can use anything else. ${this.withoutIt()} people have not yet. Continue?`)) {
      await this.load();
      return;
    }
    await this.send('put', '/api/security/policy', { requireTwoStep: value }, value ? 'Two-step sign-in is now compulsory' : 'Two-step sign-in is optional again');
  }

  async saveSso(): Promise<void> {
    if (this.form.enforce && !confirm('Passwords will stop working for everyone except the system owner. Make single sign-on compulsory?')) return;
    await this.send('put', '/api/security/sso', this.form, 'Saved');
  }
}
