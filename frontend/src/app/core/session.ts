import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { finalize, firstValueFrom, Observable, shareReplay, tap } from 'rxjs';
import { applyBranding } from './branding';

export interface MenuItem { code: string; name: string; route: string; group: string | null; actions: string[] }
export interface MenuModule { id: number; code: string; name: string; icon: string; items: MenuItem[] }
export interface MenuSection { code: string; name: string; color: string; modules: MenuModule[] }
export interface Branch { id: number; name: string; headOffice: boolean; address?: string | null; tradingName?: string | null; phone?: string | null; email?: string | null }
export interface Company {
  id: number; name: string; baseCurrency: string; allBranches: boolean; branches: Branch[];
  address?: string | null; phone?: string | null; email?: string | null; website?: string | null; taxNumber?: string | null; vatNumber?: string | null; tradingName?: string | null; bpNumber?: string | null;
}
export interface Me {
  fullName: string; email: string; username: string | null; theme: string;
  systemOwner: boolean; impersonating: boolean; homeTenantId: number; tenantId: number; tenantName: string;
  companyId: number | null; branchId: number | null;
  companies: Company[]; permissions: string[]; menu: MenuSection[]; settings: Record<string, string>; idleMinutes: number; mustSetUpTwoStep: boolean;
}
export interface Tokens { accessToken: string; refreshToken: string }

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = inject(HttpClient);
  private refreshing: Observable<Tokens> | null = null;

  readonly me = signal<Me | null>(null);
  private readonly permissions = computed(() => new Set(this.me()?.permissions ?? []));

  readonly deviceId = localStorage.getItem('deviceId') ?? this.newDeviceId();

  get tokens(): Tokens | null {
    return JSON.parse(localStorage.getItem('tokens') ?? 'null');
  }

  get context(): { companyId: number; branchId: number | null } | null {
    return JSON.parse(localStorage.getItem('context') ?? 'null');
  }

  /** System owner: the organisation being worked in. */
  get tenant(): string | null {
    return localStorage.getItem('tenant');
  }

  /** Rows a list shows unless the user picks otherwise. */
  get pageSize(): number {
    return Number(this.me()?.settings['layout.rowsPerPage']) || 20;
  }

  /** The chosen start page, if this user may open it. */
  get landingPage(): string {
    const me = this.me();
    const wanted = me?.settings['layout.landingPage'];
    const allowed = me?.menu.some(s => s.modules.some(m => m.items.some(i => i.route === wanted)));
    return allowed ? wanted! : '/dashboard';
  }

  can(permission: string): boolean {
    return this.permissions().has(permission);
  }

  /** Returns the word to send back with a code when two-step sign-in is on; otherwise signs in and returns null. */
  async signIn(identifier: string, password: string): Promise<string | null> {
    const r = await firstValueFrom(this.http.post<Tokens & { mfaRequired?: boolean; mfaToken?: string }>('/api/public/login', { identifier, password }));
    if (r.mfaRequired && r.mfaToken) return r.mfaToken;
    await this.begin({ accessToken: r.accessToken, refreshToken: r.refreshToken });
    return null;
  }

  async signInWithCode(mfaToken: string, code: string): Promise<void> {
    await this.begin(await firstValueFrom(this.http.post<Tokens>('/api/public/login/mfa', { mfaToken, code })));
  }

  /** Where to send the browser to sign in with the company account of this email address. */
  async ssoUrl(email: string): Promise<string> {
    return (await firstValueFrom(this.http.post<{ url: string }>('/api/public/sso/start', { email }))).url;
  }

  async signInWithTicket(ticket: string): Promise<void> {
    await this.begin(await firstValueFrom(this.http.post<Tokens>('/api/public/sso/exchange', { ticket })));
  }

  private async begin(tokens: Tokens): Promise<void> {
    this.forget();
    localStorage.setItem('tokens', JSON.stringify(tokens));
    await this.load();
  }

  async load(): Promise<Me> {
    let me: Me;
    try {
      me = await firstValueFrom(this.http.get<Me>('/api/me'));
    } catch (e) {
      // The remembered branch may no longer be allowed: fall back to the default one.
      if (!localStorage.getItem('context')) throw e;
      localStorage.removeItem('context');
      me = await firstValueFrom(this.http.get<Me>('/api/me'));
    }
    this.me.set(me);
    this.applyBranding(me.settings);
    this.paint(me.theme);
    return me;
  }

  /** Reloading rebuilds every screen for the new branch, so nothing from the old one stays behind. */
  switchTo(companyId: number, branchId: number | null): void {
    localStorage.setItem('context', JSON.stringify({ companyId, branchId }));
    location.assign('/dashboard');
  }

  openTenant(id: number | null): void {
    localStorage.removeItem('context');
    if (id && id !== this.me()?.homeTenantId) localStorage.setItem('tenant', String(id));
    else localStorage.removeItem('tenant');
    location.assign('/dashboard');
  }

  async signInAs(userId: number): Promise<void> {
    const tokens = await firstValueFrom(this.http.post<Tokens>(`/api/platform/users/${userId}/impersonate`, {}));
    const own = localStorage.getItem('tokens')!;
    this.forget();
    localStorage.setItem('ownerTokens', own);
    localStorage.setItem('tokens', JSON.stringify(tokens));
    location.assign('/dashboard');
  }

  async returnToOwner(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/logout', {})).catch(() => undefined);
    const own = localStorage.getItem('ownerTokens');
    this.forget();
    if (own) localStorage.setItem('tokens', own);
    location.assign('/dashboard');
  }

  /** Shared so that parallel 401s trigger one refresh only; the server rotates the token. */
  refresh(): Observable<Tokens> {
    this.refreshing ??= this.http
      .post<Tokens>('/api/public/refresh', { refreshToken: this.tokens?.refreshToken })
      .pipe(
        tap(t => localStorage.setItem('tokens', JSON.stringify(t))),
        finalize(() => (this.refreshing = null)),
        shareReplay(1),
      );
    return this.refreshing;
  }

  async signOut(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/logout', {})).catch(() => undefined);
    this.clear();
  }

  clear(): void {
    this.forget();
    this.me.set(null);
    location.assign('/login');
  }

  async setTheme(theme: string): Promise<void> {
    this.paint(theme);
    this.me.update(me => me && { ...me, theme });
    await firstValueFrom(this.http.put('/api/auth/theme', { theme }));
  }

  applyBranding(s: Record<string, string>): void {
    applyBranding(s);
  }

  private paint(theme: string): void {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('theme', theme);
  }

  private forget(): void {
    ['tokens', 'ownerTokens', 'context', 'tenant', 'lastActivity'].forEach(k => localStorage.removeItem(k));
  }

  private newDeviceId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('deviceId', id);
    return id;
  }
}

export function message(e: unknown): string {
  const err = e as { error?: { detail?: string }; message?: string };
  return err?.error?.detail ?? err?.message ?? 'Something went wrong';
}
