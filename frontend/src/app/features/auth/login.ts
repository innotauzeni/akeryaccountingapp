import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';

interface Choice { id: string | number; name: string }
interface Lookups { currencies: Choice[]; categories: Choice[]; branding: Record<string, string> }

@Component({
  imports: [FormsModule, Icon],
  template: `
    <div class="grid min-h-screen lg:grid-cols-2">
      <section class="relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex" style="background: linear-gradient(160deg, var(--sidebar), var(--sidebar-end))">
        @if (brand()['login.image']) { <img [src]="brand()['login.image']" alt="" class="absolute inset-0 h-full w-full object-cover opacity-35" /> }
        <div class="absolute -top-32 -right-32 h-96 w-96 rounded-full opacity-40 blur-3xl" style="background: var(--primary)"></div>
        <div class="absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-emerald-500 opacity-20 blur-3xl"></div>
        <div class="relative flex items-center gap-3 text-xl font-semibold">
          @if (brand()['brand.logo']) {
            <span class="flex rounded-xl bg-white p-2"><img [src]="brand()['brand.logo']" alt="" class="h-12" /></span>
            {{ brand()['brand.name'] }}
          } @else {
            <img src="logo-wide-light.png" [alt]="brand()['brand.name']" class="w-full max-w-sm" />
          }
        </div>
        <div class="relative">
          <h2 class="max-w-md text-4xl leading-tight font-bold">{{ brand()['login.headline'] }}</h2>
          <ul class="mt-8 space-y-4 text-slate-300">
            @for (point of points; track point.text) {
              <li class="flex items-center gap-3">
                <span class="flex rounded-lg bg-white/10 p-2"><app-icon [name]="point.icon" /></span>{{ point.text }}
              </li>
            }
          </ul>
        </div>
        <div class="relative text-xs text-slate-300">{{ brand()['login.footer'] }}</div>
      </section>

      <section class="flex items-center justify-center bg-white p-6 dark:bg-slate-950">
        <form class="w-full max-w-sm space-y-4" (ngSubmit)="submit()">
          <div class="flex justify-center lg:hidden">
            <img [src]="brand()['brand.logo'] || 'logo-full.png'" [alt]="brand()['brand.name']" class="max-h-28 w-auto max-w-full object-contain dark:rounded-xl dark:bg-white dark:p-2" />
          </div>
          <div>
            <h1 class="text-2xl font-bold">{{ register() ? 'Create your organisation' : 'Welcome back' }}</h1>
            <p class="mt-1 text-slate-500">{{ register() ? 'Your first company and head office are set up for you.' : 'Sign in to continue.' }}</p>
          </div>
          @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
          @if (register()) {
            <label class="block"><span class="label">Organisation name</span>
              <input class="input" name="organisationName" [(ngModel)]="form.organisationName" required /></label>
            <label class="block"><span class="label">First company name</span>
              <input class="input" name="companyName" [(ngModel)]="form.companyName" required /></label>
            <div class="grid grid-cols-2 gap-3">
              <label class="block"><span class="label">Business type</span>
                <select class="input" name="businessCategoryId" [(ngModel)]="form.businessCategoryId">
                  <option [ngValue]="null">Choose…</option>
                  @for (c of lookups()?.categories; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select></label>
              <label class="block"><span class="label">Base currency</span>
                <select class="input" name="baseCurrency" [(ngModel)]="form.baseCurrency" required>
                  @for (c of lookups()?.currencies; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select></label>
            </div>
            <label class="block"><span class="label">Your full name</span>
              <input class="input" name="fullName" [(ngModel)]="form.fullName" required /></label>
          }
          <label class="block"><span class="label">{{ register() ? 'Email' : 'Email or username' }}</span>
            <input class="input !py-2.5" name="email" [type]="register() ? 'email' : 'text'" [(ngModel)]="form.email"
              required autocomplete="username" autofocus /></label>
          <div>
            <label class="label" for="password">Password</label>
            <div class="relative">
              <input id="password" class="input !py-2.5 !pr-11" name="password" [type]="reveal() ? 'text' : 'password'"
                [(ngModel)]="form.password" required [autocomplete]="register() ? 'new-password' : 'current-password'" />
              <button type="button" class="btn-icon absolute top-1 right-1" (click)="reveal.set(!reveal())" aria-label="Show password">
                <app-icon name="eye" /></button>
            </div>
            @if (register()) { <p class="mt-1 text-xs text-slate-400">10 characters or more.</p> }
          </div>
          <label class="flex items-center gap-2 text-slate-500">
            <input type="checkbox" name="shareLocation" [(ngModel)]="shareLocation" /> Record my location in the audit trail
          </label>
          <button class="btn w-full !py-2.5" [disabled]="busy()">
            {{ busy() ? 'Please wait…' : register() ? 'Create account' : 'Sign in' }}
          </button>
          <p class="text-center text-slate-500">
            {{ register() ? 'Already registered?' : 'New here?' }}
            <button type="button" class="cursor-pointer font-medium text-[var(--primary)]" (click)="register.set(!register()); error.set('')">
              {{ register() ? 'Sign in' : 'Create a new organisation' }}
            </button>
          </p>
        </form>
      </section>
    </div>
  `,
})
export class Login implements OnInit {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);

  readonly points = [
    { icon: 'building', text: 'Multiple companies, branches and currencies' },
    { icon: 'shield', text: 'Menus and buttons that follow each role' },
    { icon: 'list', text: 'A full audit trail of who did what, and where' },
  ];
  readonly register = signal(false);
  readonly reveal = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly lookups = signal<Lookups | null>(null);
  readonly brand = signal<Record<string, string>>({});
  shareLocation = false;
  form = {
    organisationName: '', companyName: '', baseCurrency: 'USD', businessCategoryId: null as number | null,
    fullName: '', email: '', password: '',
  };

  async ngOnInit(): Promise<void> {
    try {
      const lookups = await firstValueFrom(this.http.get<Lookups>('/api/public/lookups'));
      this.lookups.set(lookups);
      this.brand.set(lookups.branding);
      this.session.applyBranding(lookups.branding);
    } catch (e) {
      this.error.set('The server cannot be reached. ' + message(e));
    }
  }

  async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.locate();
      if (this.register()) await firstValueFrom(this.http.post('/api/public/signup', this.form));
      await this.session.signIn(this.form.email, this.form.password);
      await this.router.navigateByUrl(this.session.landingPage);
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  private locate(): Promise<void> {
    sessionStorage.removeItem('position');
    if (!this.shareLocation || !navigator.geolocation) return Promise.resolve();
    return new Promise(resolve =>
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          sessionStorage.setItem('position', JSON.stringify({
            latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6), accuracy: Math.round(coords.accuracy),
          }));
          resolve();
        },
        () => resolve(),
        { timeout: 5000 },
      ),
    );
  }
}
