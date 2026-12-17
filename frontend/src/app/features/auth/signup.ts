import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Icon } from '../../shared/icon';

export interface Choice { id: string | number; name: string }
export interface Lookups { currencies: Choice[]; categories: Choice[]; branding: Record<string, string>; modules?: { code: string; name: string; about: string }[] }

type StepId = 'organisation' | 'you' | 'verify' | 'secure';

const STEPS: Record<StepId, { label: string; icon: string; title: string; help: string }> = {
  organisation: { label: 'Organisation', icon: 'building', title: 'Tell us about your business', help: 'Your first company and head office are set up for you.' },
  you: { label: 'About you', icon: 'user', title: 'Who is signing up?', help: 'You will be the administrator of this organisation.' },
  verify: { label: 'Verify', icon: 'mail', title: 'Check your email', help: 'Enter the 6-digit code we sent to' },
  secure: { label: 'Secure', icon: 'lock', title: 'Protect your account', help: 'Choose a password, then check your details.' },
};

/** Creating an organisation, one short step at a time. */
@Component({
  selector: 'app-signup',
  imports: [FormsModule, Icon],
  styles: `
    .panel { animation: slide .3s cubic-bezier(.2,.8,.2,1); }
    .panel.back { animation-name: slide-back; }
    @keyframes slide { from { opacity: 0; transform: translateX(28px); } }
    @keyframes slide-back { from { opacity: 0; transform: translateX(-28px); } }
    .dot-current { box-shadow: 0 0 0 5px color-mix(in srgb, var(--primary) 18%, transparent); }
    @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  `,
  template: `
    <ol class="mb-8 flex items-start" aria-label="Progress">
      @for (id of steps(); track id; let i = $index, last = $last) {
        <li class="relative flex flex-1 flex-col items-center" [attr.aria-current]="i === index() ? 'step' : null">
          @if (!last) {
            <span class="absolute top-5 left-1/2 h-0.5 w-full bg-slate-200 dark:bg-slate-800">
              <span class="block h-full transition-all duration-500" [style.width.%]="i < index() ? 100 : 0" style="background: var(--primary)"></span>
            </span>
          }
          <button type="button" class="relative flex h-10 w-10 items-center justify-center rounded-full border-2 transition-all duration-300"
            [class]="i < index() ? 'cursor-pointer border-transparent text-white' : i === index() ? 'dot-current border-[var(--primary)] bg-white text-[var(--primary)] dark:bg-slate-950' : 'border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-950'"
            [style.background]="i < index() ? 'var(--primary)' : null" [disabled]="i >= index()" (click)="go(i)" [attr.aria-label]="info[id].label">
            <app-icon [name]="i < index() ? 'check' : info[id].icon" />
          </button>
          <span class="mt-2 text-xs font-medium" [class]="i === index() ? '' : 'text-slate-400'">{{ info[id].label }}</span>
        </li>
      }
    </ol>

    @for (id of [step()]; track id) {
      <form class="panel space-y-4" [class.back]="backwards" (ngSubmit)="next()">
        <div>
          <p class="text-xs font-semibold tracking-wider uppercase" style="color: var(--accent, var(--primary))">Step {{ index() + 1 }} of {{ steps().length }}</p>
          <h2 class="mt-1 text-xl font-bold">{{ info[id].title }}</h2>
          <p class="mt-1 text-slate-500">{{ info[id].help }} @if (id === 'verify') { <b class="text-slate-700 dark:text-slate-200">{{ form.email }}</b> }</p>
        </div>
        @if (error()) { <div class="error" role="alert">{{ error() }}</div> }

        @switch (id) {
          @case ('organisation') {
            <label class="block"><span class="label">Organisation name</span>
              <input class="input !py-2.5" name="organisationName" [(ngModel)]="form.organisationName" required maxlength="150" autofocus /></label>
            <label class="block"><span class="label">First company name</span>
              <input class="input !py-2.5" name="companyName" [(ngModel)]="form.companyName" maxlength="150" [placeholder]="form.organisationName || 'Same as the organisation'" /></label>
            <div class="grid grid-cols-2 gap-3">
              <label class="block"><span class="label">Business type</span>
                <select class="input !py-2.5" name="businessCategoryId" [(ngModel)]="form.businessCategoryId">
                  <option [ngValue]="null">Choose…</option>
                  @for (c of lookups()?.categories; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select></label>
              <label class="block"><span class="label">Base currency</span>
                <select class="input !py-2.5" name="baseCurrency" [(ngModel)]="form.baseCurrency" required>
                  @for (c of lookups()?.currencies; track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select></label>
            </div>
            <div>
              <label class="block"><span class="label">What does your business do? (optional: we will tick the boxes for you)</span>
                <textarea class="input !h-16" name="about" [(ngModel)]="about" maxlength="1000" placeholder="For example: a supermarket with three tills and 12 staff"></textarea></label>
              <div class="mt-1 flex flex-wrap items-center gap-2">
                <button type="button" class="btn-light" (click)="suggest()" [disabled]="about.trim().length < 10 || suggesting()">{{ suggesting() ? 'Thinking…' : 'Suggest for me' }}</button>
                <span class="text-xs text-slate-500">{{ suggestedBy() === 'AI' ? 'Suggested by AI: change anything you like.' : suggestedBy() === 'RULES' ? 'Suggested from your words: change anything you like.' : 'Leave out names and numbers: the text may be sent to an AI service.' }}</span>
              </div>
            </div>
            <fieldset>
              <legend class="label">What do you need? Choose only what you will use; more can be switched on later.</legend>
              <div class="grid max-h-56 gap-1.5 overflow-y-auto sm:grid-cols-2">
                @for (m of lookups()?.modules ?? []; track m.code) {
                  <label class="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700" [class.!border-[var(--primary)]]="wanted[m.code]">
                    <input type="checkbox" class="mt-0.5" [name]="'want' + m.code" [attr.name]="'want' + m.code" [(ngModel)]="wanted[m.code]" />
                    <span><span class="block font-medium">{{ m.name }}</span><span class="block text-xs text-slate-500">{{ m.about }}</span>@if (why()[m.code]; as reason) { <span class="block text-xs text-emerald-700">{{ reason }}</span> }</span></label>
                }
              </div>
            </fieldset>
          }
          @case ('you') {
            <label class="block"><span class="label">Your full name</span>
              <input class="input !py-2.5" name="fullName" [(ngModel)]="form.fullName" required maxlength="150" autocomplete="name" autofocus /></label>
            <label class="block"><span class="label">Email</span>
              <input class="input !py-2.5" type="email" name="email" [(ngModel)]="form.email" required maxlength="190" autocomplete="email" /></label>
          }
          @case ('verify') {
            <div class="relative">
              <div class="grid grid-cols-6 gap-2" aria-hidden="true">
                @for (i of [0, 1, 2, 3, 4, 5]; track i) {
                  <span class="flex h-14 items-center justify-center rounded-xl border-2 text-2xl font-bold transition"
                    [class]="i === code.length ? 'dot-current border-[var(--primary)]' : code[i] ? 'border-[var(--primary)]' : 'border-slate-200 dark:border-slate-800'">{{ code[i] }}</span>
                }
              </div>
              <input class="absolute inset-0 h-full w-full cursor-text opacity-0" name="code" [ngModel]="code" (ngModelChange)="typed($event)"
                inputmode="numeric" autocomplete="one-time-code" aria-label="Verification code" autofocus />
            </div>
            <p class="text-center text-slate-500">
              Nothing yet? Check your spam folder or
              <button type="button" class="cursor-pointer font-medium text-[var(--primary)] disabled:cursor-default disabled:text-slate-400"
                [disabled]="wait() > 0 || busy()" (click)="sendCode()">{{ wait() > 0 ? 'resend in ' + wait() + 's' : 'send it again' }}</button>
            </p>
          }
          @case ('secure') {
            <div>
              <label class="label" for="new-password">Password</label>
              <div class="relative">
                <input id="new-password" class="input !py-2.5 !pr-11" name="password" [type]="reveal() ? 'text' : 'password'"
                  [(ngModel)]="form.password" required minlength="10" maxlength="72" autocomplete="new-password" autofocus />
                <button type="button" class="btn-icon absolute top-1 right-1" (click)="reveal.set(!reveal())" aria-label="Show password"><app-icon name="eye" /></button>
              </div>
              <div class="mt-2 flex gap-1" aria-hidden="true">
                @for (i of [1, 2, 3, 4]; track i) {
                  <span class="h-1.5 flex-1 rounded-full transition-colors" [class]="i <= strength() ? colours[strength()] : 'bg-slate-200 dark:bg-slate-800'"></span>
                }
              </div>
              <p class="mt-1 text-xs text-slate-400">10 characters or more. Mix letters, numbers and symbols.</p>
            </div>
            <dl class="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
              @for (row of summary(); track row[0]) {
                <div class="flex justify-between gap-4 py-0.5"><dt class="text-slate-400">{{ row[0] }}</dt><dd class="truncate text-right font-medium">{{ row[1] }}</dd></div>
              }
            </dl>
            <label class="flex items-center gap-2 text-slate-500">
              <input type="checkbox" name="shareLocation" [(ngModel)]="shareLocation" /> Record my location in the audit trail
            </label>
          }
        }

        <div class="flex gap-3 pt-2">
          @if (index() > 0) { <button type="button" class="btn-light" (click)="go(index() - 1)">Back</button> }
          <button class="btn flex-1 !py-2.5" [disabled]="busy()">
            {{ busy() ? 'Please wait…' : id === 'secure' ? 'Create account' : id === 'verify' ? 'Verify email' : 'Continue' }}
          </button>
        </div>
      </form>
    }
  `,
})
export class Signup implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);

  readonly lookups = input<Lookups | null>(null);
  readonly created = output<{ email: string; password: string; shareLocation: boolean }>();

  readonly info = STEPS;
  readonly colours = ['', 'bg-red-500', 'bg-amber-500', 'bg-lime-500', 'bg-emerald-500'];
  readonly verifyNeeded = signal(false);
  readonly steps = computed<StepId[]>(() => this.verifyNeeded() ? ['organisation', 'you', 'verify', 'secure'] : ['organisation', 'you', 'secure']);
  readonly index = signal(0);
  readonly step = computed(() => this.steps()[this.index()]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly reveal = signal(false);
  readonly wait = signal(0);

  form = { organisationName: '', companyName: '', baseCurrency: 'USD', businessCategoryId: null as number | null, fullName: '', email: '', password: '' };
  code = '';
  shareLocation = false;
  backwards = false;
  private verified = { email: '', token: '' };
  private sentTo = '';
  private timer?: ReturnType<typeof setInterval>;

  async ngOnInit(): Promise<void> {
    try {
      const needs = await firstValueFrom(this.http.get<{ verifyEmail: boolean }>('/api/public/signup/requirements'));
      this.verifyNeeded.set(needs.verifyEmail);
    } catch (e) {
      this.error.set(message(e));
    }
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  go(index: number): void {
    this.backwards = index < this.index();
    this.error.set('');
    this.index.set(index);
  }

  strength(): number {
    const p = this.form.password;
    if (!p) return 0;
    if (p.length < 10) return 1;
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(p)).length;
    return Math.min(4, 1 + (kinds > 1 ? 1 : 0) + (kinds > 2 ? 1 : 0) + (p.length >= 14 ? 1 : 0));
  }

  wanted: Record<string, boolean> = {};
  about = '';
  readonly suggesting = signal(false);
  readonly suggestedBy = signal('');
  readonly why = signal<Record<string, string>>({});

  /** Ticks what fits the description; the person still decides. */
  async suggest(): Promise<void> {
    this.suggesting.set(true);
    this.error.set('');
    try {
      const out = await firstValueFrom(this.http.post<{ source: string; modules: { code: string; why: string }[] }>('/api/public/signup/suggest', { description: this.about.trim() }));
      this.wanted = Object.fromEntries(out.modules.map(m => [m.code, true]));
      this.why.set(Object.fromEntries(out.modules.map(m => [m.code, m.why])));
      this.suggestedBy.set(out.source);
    } catch (e) {
      this.error.set(message(e));
    }
    this.suggesting.set(false);
  }

  private chosen(): string[] {
    return Object.entries(this.wanted).filter(([, on]) => on).map(([code]) => code);
  }

  summary(): [string, string][] {
    return [
      ['Organisation', this.form.organisationName],
      ['Company', this.form.companyName || this.form.organisationName],
      ['Currency', this.form.baseCurrency],
      ['Administrator', this.form.fullName],
      ['Email', this.form.email],
      ['You will use', (this.lookups()?.modules ?? []).filter(m => this.wanted[m.code]).map(m => m.name).join(', ')],
    ];
  }

  typed(value: string): void {
    this.code = value.replace(/\D/g, '').slice(0, 6);
    if (this.code.length === 6 && !this.busy()) this.next();
  }

  async next(): Promise<void> {
    const problem = this.problem();
    if (problem) {
      this.error.set(problem);
      return;
    }
    await this.run(async () => {
      switch (this.step()) {
        case 'you':
          if (this.verifyNeeded() && this.verified.email !== this.form.email) {
            // Coming back to this step must not ask for a second code within the minute.
            if (this.sentTo !== this.form.email || this.wait() === 0) await this.request();
            this.go(this.index() + 1);
          } else {
            this.go(this.verifyNeeded() ? this.index() + 2 : this.index() + 1);
          }
          break;
        case 'verify': {
          const { token } = await firstValueFrom(this.http.post<{ token: string }>('/api/public/signup/verify', { email: this.form.email, code: this.code }));
          this.verified = { email: this.form.email, token };
          this.go(this.index() + 1);
          break;
        }
        case 'secure':
          await firstValueFrom(this.http.post('/api/public/signup', {
            ...this.form, companyName: this.form.companyName || this.form.organisationName,
            verificationToken: this.verified.email === this.form.email ? this.verified.token : null,
            modules: this.chosen(),
          }));
          this.created.emit({ email: this.form.email, password: this.form.password, shareLocation: this.shareLocation });
          break;
        default:
          this.go(this.index() + 1);
      }
    });
  }

  sendCode(): Promise<void> {
    return this.run(() => this.request());
  }

  private problem(): string {
    const f = this.form;
    switch (this.step()) {
      case 'organisation': return !f.organisationName.trim() ? 'Enter the name of your organisation' : this.lookups()?.modules?.length && !this.chosen().length ? 'Choose at least one thing you need' : '';
      case 'you':
        if (!f.fullName.trim()) return 'Enter your full name';
        return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email) ? '' : 'Enter a valid email address';
      case 'verify': return this.code.length === 6 ? '' : 'Enter all 6 digits';
      default: return f.password.length >= 10 ? '' : 'The password needs 10 characters or more';
    }
  }

  private async request(): Promise<void> {
    await firstValueFrom(this.http.post('/api/public/signup/code', { email: this.form.email }));
    this.sentTo = this.form.email;
    this.code = '';
    this.wait.set(60);
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.wait.update(s => s - 1);
      if (this.wait() <= 0) clearInterval(this.timer);
    }, 1000);
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await work();
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
