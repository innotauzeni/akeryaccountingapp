import { Letterhead } from '../../shared/print-letterhead';
import { HttpClient } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { MenuItem, MenuModule, Session } from '../../core/session';
import { Tracker } from '../../core/tracker';
import { Icon } from '../../shared/icon';
import { GlobalSearch } from './global-search';

interface Entry { key: string; folder: string | null; items: MenuItem[] }

/** A full-page form belongs to the menu entry of its list: /products/new is under /m/products. */
function listOf(url: string): string {
  return url.split('?')[0].replace(/^\/cash\/statements$/, '/cash/reconciliation').replace(/^\/(products|approval-rules|customers|suppliers|companies|branches)\/.+$/, '/m/$1');
}

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, GlobalSearch, Letterhead],
  template: `
    @if (session.me(); as me) {
      <div class="flex min-h-screen">
        @if (menuOpen()) {
          <div class="fixed inset-0 z-20 bg-black/40 lg:hidden print:hidden" (click)="menuOpen.set(false)"></div>
          <aside class="print:hidden fixed inset-y-0 left-0 z-30 flex h-screen w-[var(--sidebar-width)] shrink-0 flex-col lg:sticky lg:top-0 lg:h-screen"
            style="background: linear-gradient(165deg, var(--sidebar), var(--sidebar-end)); color: var(--sidebar-text)">
            <a routerLink="/dashboard" class="flex h-20 shrink-0 items-center gap-3 border-b border-white/15 px-4 text-lg font-bold text-white">
              @if (me.settings['brand.logo']) {
                <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white p-1"><img [src]="me.settings['brand.logo']" alt="" class="max-h-full max-w-full" /></span>
                <span class="truncate">{{ me.settings['brand.name'] }}</span>
              } @else {
                <img src="logo-wide-light.png" [alt]="me.settings['brand.name']" class="mx-auto max-h-14 w-full object-contain" />
              }
            </a>
            <nav class="nav-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 py-3" aria-label="Main menu">
              <a routerLink="/dashboard" routerLinkActive="nav-active" class="nav-main">
                <app-icon name="home" class="!h-[18px] !w-[18px]" /> Dashboard
              </a>
              @for (section of me.menu; track section.code) {
                <div class="px-3 pt-5 pb-1.5 text-[10px] font-bold tracking-[0.14em] text-[var(--accent)] uppercase">{{ section.name }}</div>
                @if (section.code === 'FINANCE' && section.modules.length === 1) {
                  <!-- only one part of the system: its screens are listed straight away -->
                  @for (item of section.modules[0].items; track item.code) {
                    <a [routerLink]="item.route" routerLinkActive="nav-active" [routerLinkActiveOptions]="{ exact: isParent(item, section.modules[0]) }" class="nav-main">
                      <app-icon [name]="section.modules[0].icon" class="!h-[18px] !w-[18px]" /><span class="mr-auto truncate">{{ item.name }}</span></a>
                  }
                } @else {
                @for (module of section.modules; track module.code) {
                  <button class="nav-main" [class.bg-white/10]="open().has(module.code)" (click)="toggleModule(module.code)"
                    [attr.aria-expanded]="open().has(module.code)" [title]="module.name">
                    <app-icon [name]="module.icon" class="!h-[18px] !w-[18px]" />
                    <span class="mr-auto truncate">{{ short(module.name) }}</span>
                    <app-icon [name]="open().has(module.code) ? 'down' : 'right'" class="!h-3.5 !w-3.5 opacity-60" />
                  </button>
                  @if (open().has(module.code)) {
                    <div class="nav-tree my-1 space-y-0.5">
                      @for (entry of entries(module); track entry.key) {
                        @if (entry.folder) {
                          <button class="nav-sub font-medium" (click)="toggle(entry.key)" [attr.aria-expanded]="open().has(entry.key)">
                            <span class="mr-auto truncate">{{ entry.folder }}</span>
                            <app-icon [name]="open().has(entry.key) ? 'down' : 'right'" class="!h-3 !w-3 opacity-60" />
                          </button>
                        }
                        @if (!entry.folder || open().has(entry.key)) {
                          <div [class]="entry.folder ? 'nav-tree !ml-3 space-y-0.5' : ''">
                            @for (item of entry.items; track item.code) {
                              @if (item.route.startsWith('https://')) {
                                <a [href]="item.route" target="_blank" rel="noopener" class="nav-sub">{{ item.name }} ↗</a>
                              } @else {
                                <a [routerLink]="item.route" routerLinkActive="nav-active" [routerLinkActiveOptions]="{ exact: isParent(item, module) }" class="nav-sub">{{ item.name }}</a>
                              }
                            }
                          </div>
                        }
                      }
                    </div>
                  }
                }
                }
              }
            </nav>
            <div class="m-3 flex shrink-0 items-center gap-3 rounded-xl bg-white/10 p-2.5">
              <a routerLink="/profile" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 font-bold">{{ initials() }}</a>
              <a routerLink="/profile" class="min-w-0 flex-1">
                <div class="truncate text-xs font-semibold">{{ me.email }}</div>
                <div class="truncate text-[11px] text-white/65">{{ me.systemOwner ? 'System Owner' : me.fullName }}</div>
              </a>
              <button class="flex cursor-pointer rounded-lg bg-white/15 p-2 hover:bg-white/25" aria-label="Sign out" title="Sign out" (click)="session.signOut()"><app-icon name="logout" /></button>
            </div>
          </aside>
        }

        <div class="flex min-w-0 flex-1 flex-col">
          @if (me.impersonating) {
            <div class="flex items-center justify-center gap-3 bg-amber-500 px-4 py-1.5 font-medium text-black">
              You are signed in as {{ me.fullName }} ({{ me.email }})
              <button class="cursor-pointer underline" (click)="session.returnToOwner()">Return to my account</button>
            </div>
          } @else if (me.systemOwner && me.tenantId !== me.homeTenantId) {
            <div class="flex items-center justify-center gap-3 bg-amber-500 px-4 py-1.5 font-medium text-black">
              Working inside {{ me.tenantName }}
              <button class="cursor-pointer underline" (click)="session.openTenant(null)">Back to platform</button>
            </div>
          }
          <header class="print:hidden sticky top-0 z-10 flex min-h-20 flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900">
            <button class="btn-icon" (click)="menuOpen.set(!menuOpen())" aria-label="Toggle menu"><app-icon name="menu" class="!h-5 !w-5" /></button>
            <a routerLink="/dashboard" class="shrink-0" [class.lg:hidden]="menuOpen()" aria-label="Home">
              <img [src]="me.settings['brand.logo'] || 'logo-mark.png'" alt="" class="h-9 max-w-24 object-contain dark:rounded dark:bg-white dark:p-0.5" />
            </a>
            <app-global-search />
            <div class="hidden min-w-0 md:block">
              @if (crumb(); as c) {
                <div class="text-xs text-slate-400">{{ c.module }} / {{ c.page }}</div>
                <div class="text-lg leading-tight font-bold">{{ c.page }}</div>
              } @else { <div class="text-lg font-bold">Dashboard</div> }
            </div>

            <div class="ml-auto flex items-center gap-2">
              <div class="relative">
                <button class="btn !justify-start !px-3" (click)="panel.set(panel() === 'context' ? '' : 'context')" aria-label="Company and branch">
                  <app-icon name="building" />
                  <span class="hidden text-left leading-tight sm:block">
                    <span class="block max-w-40 truncate text-xs font-bold">{{ current()?.name ?? 'No company' }}</span>
                    <span class="block text-[10px] opacity-80">{{ branchName() }}</span>
                  </span>
                  <app-icon name="down" />
                </button>
                @if (panel() === 'context') {
                  <div class="fixed inset-0 h-screen" (click)="panel.set('')"></div>
                  <div class="card absolute right-0 mt-2 w-72 space-y-3 shadow-lg">
                    @if (tenants().length) {
                      <label class="block"><span class="label">Organisation</span>
                        <select class="input" aria-label="Organisation" (change)="session.openTenant(+$any($event.target).value)">
                          @for (t of tenants(); track t.id) { <option [value]="t.id" [selected]="t.id === me.tenantId">{{ t.name }}</option> }
                        </select></label>
                    }
                    <label class="block"><span class="label">Company</span>
                      <select class="input" aria-label="Company" (change)="company($any($event.target).value)">
                        @for (c of me.companies; track c.id) { <option [value]="c.id" [selected]="c.id === me.companyId">{{ c.name }}</option> }
                      </select></label>
                    <label class="block"><span class="label">Branch</span>
                      <select class="input" aria-label="Branch" (change)="branch($any($event.target).value)">
                        @if (current()?.allBranches) { <option value="" [selected]="!me.branchId">All branches</option> }
                        @for (b of current()?.branches; track b.id) {
                          <option [value]="b.id" [selected]="b.id === me.branchId">{{ b.name }}{{ b.headOffice ? ' (HO)' : '' }}</option>
                        }
                      </select></label>
                  </div>
                }
              </div>
              <button class="btn-light" (click)="session.setTheme(me.theme === 'dark' ? 'light' : 'dark')"
                [attr.aria-label]="me.theme === 'dark' ? 'Light mode' : 'Dark mode'">
                <app-icon [name]="me.theme === 'dark' ? 'sun' : 'moon'" class="!h-5 !w-5" />
              </button>
              @if (session.can('APR.INBOX.VIEW')) {
                <button type="button" class="btn-light relative" [attr.aria-label]="'Notifications: ' + attention()" title="Needs attention" (click)="panel.set(panel() === 'bell' ? '' : 'bell')">
                  <app-icon name="bell" class="!h-5 !w-5" />
                  @if (attention()) { <span class="absolute -top-1.5 -right-1.5 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{{ attention() }}</span> }
                </button>
                @if (panel() === 'bell') {
                  <div class="card absolute top-16 right-4 z-30 w-80 !p-2 shadow-xl">
                    @if (pending()) { <a class="menu-item" routerLink="/approvals" (click)="panel.set('')"><span class="mr-auto">Waiting for approval</span><span class="badge badge-amber">{{ pending() }}</span></a> }
                    @for (n of notices(); track n.title) {
                      <a class="menu-item" [routerLink]="n.route" (click)="panel.set('')"><span class="mr-auto">{{ n.title }}</span><span class="badge" [class]="n.tone === 'red' ? 'badge-red' : 'badge-amber'">{{ n.count }}</span></a>
                    }
                    @if (!attention()) { <p class="p-3 text-slate-500">Nothing needs your attention.</p> }
                  </div>
                }
              }
            </div>
          </header>
          <main class="flex-1 p-4 lg:p-6"><app-letterhead /><router-outlet /></main>
          @if (tracker.warning()) {
            <div class="modal-backdrop">
              <div class="card max-w-sm text-center" role="alertdialog" aria-label="Are you still there?">
                <div class="text-lg font-bold">Are you still there?</div>
                <p class="my-3">For your security you will be signed out in <strong>{{ tracker.warning() }}</strong> seconds.</p>
                <button class="btn" (click)="tracker.touch()">Stay signed in</button>
              </div>
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class Shell {
  readonly session = inject(Session);

  /** An item whose address starts a sibling's (CRM "/crm" and "/crm/leads") is lit only on its own page, not on its siblings' pages. */
  isParent(item: { code: string; route: string }, module: { items: { code: string; route: string }[] }): boolean {
    return module.items.some(i => i.code !== item.code && i.route.startsWith(item.route + '/'));
  }

  readonly tracker = inject(Tracker);
  readonly menuOpen = signal(window.innerWidth >= 1024);
  readonly panel = signal('');
  readonly pending = signal(0);
  readonly notices = signal<{ title: string; count: number; route: string; tone: string }[]>([]);
  readonly attention = computed(() => this.pending() + this.notices().length);
  readonly tenants = signal<{ id: number; name: string }[]>([]);
  readonly open = signal(new Set<string>(JSON.parse(localStorage.getItem('openModules') ?? '[]')));
  private readonly url = signal('');
  readonly current = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId));
  readonly branchName = computed(() =>
    this.current()?.branches.find(b => b.id === this.session.me()?.branchId)?.name ?? 'Company-wide');
  readonly initials = computed(() =>
    (this.session.me()?.fullName ?? '').split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join(''));
  readonly crumb = computed(() => {
    const path = listOf(this.url());
    for (const section of this.session.me()?.menu ?? []) {
      for (const module of section.modules) {
        const item = module.items.find(i => i.route === path) ?? module.items.find(i => path.startsWith(i.route + '/'));
        if (item) return { module: module.name, page: item.name };
      }
    }
    return null;
  });

  constructor() {
    const http = inject(HttpClient);
    const router = inject(Router);
    if (this.session.me()?.systemOwner) {
      firstValueFrom(http.get<{ items: { id: number; name: string }[] }>('/api/platform/tenants', { params: { size: 200, sort: 'name,asc' } }))
        .then(r => this.tenants.set(r.items));
    }
    const notify = () => {
      if (this.session.can('APR.INBOX.VIEW')) {
        http.get<{ total: number }>('/api/approvals').subscribe({ next: r => this.pending.set(r.total), error: () => undefined });
        http.get<{ title: string; count: number; route: string; tone: string }[]>('/api/notifications').subscribe({ next: n => this.notices.set(n), error: () => undefined });
      }
    };
    notify();
    this.url.set(router.url);
    this.reveal(router.url);
    const destroy = inject(DestroyRef);
    destroy.onDestroy(this.tracker.start());
    this.tracker.reportSoon();
    router.events
      .pipe(filter(e => e instanceof NavigationEnd), takeUntilDestroyed(destroy))
      .subscribe(e => {
        const next = (e as NavigationEnd).urlAfterRedirects;
        this.url.set(next);
        this.reveal(next);
        notify();
        this.tracker.reportSoon();
        if (window.innerWidth < 1024) this.menuOpen.set(false);
      });
  }

  /** Screens sharing a folder name are gathered, in the order the first one appears. */
  entries(module: MenuModule): Entry[] {
    const entries: Entry[] = [];
    for (const item of module.items) {
      const key = item.group ? `${module.code}/${item.group}` : item.code;
      const found = entries.find(e => e.key === key);
      if (found) found.items.push(item);
      else entries.push({ key, folder: item.group, items: [item] });
    }
    return entries;
  }

  /** One main menu open at a time keeps the sidebar short. */
  toggleModule(code: string): void {
    const modules = new Set((this.session.me()?.menu ?? []).flatMap(s => s.modules.map(m => m.code)));
    const next = new Set([...this.open()].filter(key => !modules.has(key)));
    if (!this.open().has(code)) next.add(code);
    this.open.set(next);
    localStorage.setItem('openModules', JSON.stringify([...next]));
  }

  /** "Procurement Management" reads as "Procurement": the full name stays in the tooltip. */
  short(name: string): string {
    return name.replace(/ Management$/, '');
  }

  /** Open the menu and folder that hold the current screen, e.g. after a search or a reload. */
  private reveal(url: string): void {
    const path = listOf(url);
    for (const module of (this.session.me()?.menu ?? []).flatMap(s => s.modules)) {
      const item = module.items.find(i => i.route === path) ?? module.items.find(i => path.startsWith(i.route + '/'));
      if (item) {
        const next = new Set(this.open()).add(module.code);
        if (item.group) next.add(`${module.code}/${item.group}`);
        this.open.set(next);
      }
    }
  }

  toggle(code: string): void {
    const next = new Set(this.open());
    if (!next.delete(code)) next.add(code);
    this.open.set(next);
    localStorage.setItem('openModules', JSON.stringify([...next]));
  }

  company(id: string): void {
    const company = this.session.me()!.companies.find(c => c.id === Number(id))!;
    this.session.switchTo(company.id, company.allBranches ? null : (company.branches[0]?.id ?? null));
  }

  branch(id: string): void {
    this.session.switchTo(this.session.me()!.companyId!, id ? Number(id) : null);
  }
}
