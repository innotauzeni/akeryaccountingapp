import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Lookups, Signup } from './signup';
import { ForgotPassword } from './forgot-password';


@Component({
  imports: [FormsModule, Icon, Signup, ForgotPassword],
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
        <div class="w-full" [class]="register() ? 'max-w-md' : 'max-w-sm'">
          <div class="mb-4 flex justify-center lg:hidden">
            <img [src]="brand()['brand.logo'] || 'logo-full.png'" [alt]="brand()['brand.name']" class="max-h-28 w-auto max-w-full object-contain dark:rounded-xl dark:bg-white dark:p-2" />
          </div>
          @if (register()) {
            <h1 class="mb-6 text-center text-2xl font-bold">Create your organisation</h1>
            @if (error()) { <div class="error mb-4" role="alert">{{ error() }}</div> }
            <app-signup [lookups]="lookups()" (created)="registered($event)" />
          } @else if (mfaToken()) {
            <form class="space-y-4" (ngSubmit)="verify()">
              <div>
                <h1 class="text-2xl font-bold">Enter your code</h1>
                <p class="mt-1 text-slate-500">Open your authenticator app and type the six-digit code for this account. Lost your phone? Use one of your recovery codes.</p>
              </div>
              @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
              <label class="block"><span class="label">Code</span>
                <input class="input !py-2.5 text-center text-xl tracking-widest" name="code" [(ngModel)]="code" required inputmode="text" autocomplete="one-time-code" autofocus maxlength="30" /></label>
              <button class="btn w-full !py-2.5" [disabled]="busy() || !code.trim()">{{ busy() ? 'Checking…' : 'Sign in' }}</button>
              <button type="button" class="w-full cursor-pointer text-sm text-slate-500 hover:underline" (click)="back()">Back</button>
            </form>
          } @else if (forgot()) {
            <app-forgot-password [email]="form.email" (done)="forgot.set(false); form.email = $event; form.password = ''" />
          } @else {
            <form class="space-y-4" (ngSubmit)="submit()">
              <div>
                <h1 class="text-2xl font-bold">Welcome back</h1>
                <p class="mt-1 text-slate-500">Sign in to continue.</p>
              </div>
              @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
              <label class="block"><span class="label">Email or username</span>
                <input class="input !py-2.5" name="email" [(ngModel)]="form.email" required autocomplete="username" autofocus /></label>
              <div>
                <div class="flex items-baseline justify-between"><label class="label" for="password">Password</label>
                  <button type="button" class="cursor-pointer text-xs font-medium text-[var(--primary)]" (click)="forgot.set(true); error.set('')">Forgot password?</button></div>
                <div class="relative">
                  <input id="password" class="input !py-2.5 !pr-11" name="password" [type]="reveal() ? 'text' : 'password'"
                    [(ngModel)]="form.password" required autocomplete="current-password" />
                  <button type="button" class="btn-icon absolute top-1 right-1" (click)="reveal.set(!reveal())" aria-label="Show password">
                    <app-icon name="eye" /></button>
                </div>
              </div>
              <label class="flex items-center gap-2 text-slate-500">
                <input type="checkbox" name="shareLocation" [(ngModel)]="shareLocation" /> Record my location in the audit trail
              </label>
              <button class="btn w-full !py-2.5" [disabled]="busy()">{{ busy() ? 'Please wait…' : 'Sign in' }}</button>
              <button type="button" class="btn-light w-full !py-2.5" [disabled]="busy()" (click)="company()">Sign in with your company account</button>
            </form>
          }
          <p class="mt-4 text-center text-slate-500">
            {{ register() ? 'Already registered?' : 'New here?' }}
            <button type="button" class="cursor-pointer font-medium text-[var(--primary)]" (click)="register.set(!register()); forgot.set(false); error.set('')">
              {{ register() ? 'Sign in' : 'Create a new organisation' }}
            </button>
          </p>
          <p class="mt-2 text-center text-sm"><a href="documentation" class="text-slate-500 hover:underline">Documentation and guides</a></p>
        </div>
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
  readonly forgot = signal(false);
  readonly mfaToken = signal('');
  code = '';
  readonly reveal = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly lookups = signal<Lookups | null>(null);
  readonly brand = signal<Record<string, string>>({});
  shareLocation = false;
  form = { email: '', password: '' };

  /** Single sign-on: the identity provider of the email address typed above. */
  async company(): Promise<void> {
    this.error.set('');
    if (!this.form.email.includes('@')) {
      this.error.set('Type your work email address first, then choose this.');
      return;
    }
    this.busy.set(true);
    try {
      location.assign(await this.session.ssoUrl(this.form.email.trim()));
    } catch (e) {
      this.error.set('Single sign-on is not set up for that email address.');
      this.busy.set(false);
    }
  }

  async ngOnInit(): Promise<void> {
    if (new URLSearchParams(location.search).has('signup')) this.register.set(true);
    const problem = new URLSearchParams(location.search).get('ssoError');
    if (problem) {
      this.error.set(problem);
      history.replaceState(null, '', location.pathname);
    }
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
      const challenge = await this.session.signIn(this.form.email, this.form.password);
      if (challenge) {
        this.mfaToken.set(challenge);
        this.code = '';
        return;
      }
      await this.router.navigateByUrl(this.session.landingPage);
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** The second step: the code from the authenticator app, or a recovery code. */
  async verify(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.session.signInWithCode(this.mfaToken(), this.code);
      this.mfaToken.set('');
      this.form.password = '';
      await this.router.navigateByUrl(this.session.landingPage);
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  back(): void {
    this.mfaToken.set('');
    this.error.set('');
    this.form.password = '';
  }

  /** The organisation now exists: sign the new administrator in. */
  registered(account: { email: string; password: string; shareLocation: boolean }): Promise<void> {
    this.form = { email: account.email, password: account.password };
    this.shareLocation = account.shareLocation;
    return this.submit();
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
