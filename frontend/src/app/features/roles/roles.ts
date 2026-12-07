import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Item { code: string; name: string; actions: string[]; sentences: Record<string, string> }
interface Module { id: number; name: string; icon: string; items: Item[] }
interface Section { code: string; name: string; modules: Module[] }
interface Role { id?: number; name: string; description: string; systemRole: boolean; thisCompanyOnly: boolean; menus: number[]; permissions: string[] }

const ORDER = ['VIEW', 'CREATE', 'EDIT', 'DELETE', 'SUBMIT', 'APPROVE', 'POST', 'REVERSE', 'FISCALISE', 'PRINT', 'EXPORT', 'RESET_PASSWORD'];

@Component({
  imports: [FormsModule, HasPermission, Icon],
  template: `
    <div class="page-head">
      <app-icon name="shield" class="!h-8 !w-8 text-indigo-500" />
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Roles &amp; permissions</h1>
        <p class="text-slate-500">A role is a job, such as Cashier or Accountant. Tick what people in that job may do.</p>
      </div>
      <button *hasPermission="'SEC.ROLE.CREATE'" class="btn" (click)="select(null)"><app-icon name="plus" /> New role</button>
    </div>

    <div class="grid items-start gap-4 lg:grid-cols-[17rem_1fr]">
      <div class="card !p-2">
        <input class="input mb-2" placeholder="Find a role" aria-label="Find a role" [ngModel]="query()" (ngModelChange)="query.set($event)" />
        @for (r of found(); track r.id) {
          <button class="menu-item" [class.bg-slate-100]="role()?.id === r.id" [class.dark:bg-slate-800]="role()?.id === r.id" (click)="select(r)">
            <app-icon name="shield" /><span class="mr-auto">{{ r.name }}</span>
            @if (r.systemRole) { <span class="badge">Full access</span> } @else if (r.thisCompanyOnly) { <span class="badge badge-amber">This company</span> }
          </button>
        }
      </div>

      @if (role(); as r) {
        <form class="space-y-4" (ngSubmit)="save()">
          <div class="section">
            <h2>About this role</h2>
            <div class="grid gap-4 md:grid-cols-3">
              <label><span class="label">Role name *</span><input class="input" name="name" [(ngModel)]="r.name" required [disabled]="r.systemRole" /></label>
              <label><span class="label">What is this job?</span><input class="input" name="description" [(ngModel)]="r.description" [disabled]="r.systemRole" /></label>
              <label><span class="label">Where can it be used?</span>
                <select class="input" name="thisCompanyOnly" [(ngModel)]="r.thisCompanyOnly" [disabled]="r.systemRole">
                  <option [ngValue]="false">All our companies</option><option [ngValue]="true">This company only</option>
                </select></label>
            </div>
            <p class="mt-3 text-slate-500">{{ summary() }}</p>
          </div>

          @if (r.systemRole) {
            <div class="card">This is the Super Admin role. It can always do everything in your organisation, so there is nothing to tick.</div>
          } @else {
            @for (section of catalogue(); track section.code) {
              @for (module of section.modules; track module.id) {
                <div class="card !p-0">
                  <div class="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                    <app-icon [name]="module.icon" class="!h-5 !w-5 text-indigo-500" />
                    <button type="button" class="mr-auto cursor-pointer text-left font-bold" (click)="expand(module.id)" [attr.aria-expanded]="open().has(module.id)">
                      {{ module.name }} <span class="badge ml-1" [class.badge-green]="level(module) !== 'No access'">{{ level(module) }}</span>
                    </button>
                    <div class="flex gap-1" role="group" [attr.aria-label]="'Access to ' + module.name">
                      <button type="button" class="action !px-3" (click)="set(module, 'none')">No access</button>
                      <button type="button" class="action !px-3" (click)="set(module, 'view')">View only</button>
                      <button type="button" class="action !px-3" (click)="set(module, 'all')">Everything</button>
                    </div>
                    <button type="button" class="btn-icon" (click)="expand(module.id)" [attr.aria-label]="'Show details of ' + module.name"><app-icon [name]="open().has(module.id) ? 'down' : 'right'" /></button>
                  </div>
                  @if (open().has(module.id)) {
                    @for (item of module.items; track item.code) {
                      <div class="border-b border-slate-100 px-4 py-3 last:border-0 dark:border-slate-800">
                        <div class="mb-1 font-semibold">{{ item.name }}</div>
                        <div class="grid gap-1 md:grid-cols-2">
                          @for (action of ordered(item); track action) {
                            <label class="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1 hover:bg-slate-50 dark:hover:bg-slate-800">
                              <input type="checkbox" class="mt-0.5" [checked]="has(item, action)" (change)="toggle(module, item, action)" />
                              <span>{{ item.sentences[action] }}</span>
                            </label>
                          }
                        </div>
                      </div>
                    }
                  }
                </div>
              }
            }
            <div class="flex gap-2">
              @if (session.can(r.id ? 'SEC.ROLE.EDIT' : 'SEC.ROLE.CREATE')) { <button class="btn">Save role</button> }
              @if (r.id) { <button *hasPermission="'SEC.ROLE.DELETE'" type="button" class="btn-light !text-red-600" (click)="remove()"><app-icon name="trash" /> Delete</button> }
            </div>
          }
        </form>
      } @else {
        <div class="card py-16 text-center text-slate-400">Choose a role on the left, or create a new one.</div>
      }
    </div>
  `,
})
export class Roles implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(Session);
  readonly roles = signal<Role[]>([]);
  readonly catalogue = signal<Section[]>([]);
  readonly role = signal<Role | null>(null);
  readonly open = signal(new Set<number>());
  readonly query = signal('');
  readonly found = computed(() => this.roles().filter(r => r.name.toLowerCase().includes(this.query().toLowerCase())));
  readonly summary = computed(() => {
    const r = this.role();
    if (!r || r.systemRole) return 'Can do everything.';
    const areas = this.catalogue().flatMap(s => s.modules).filter(m => m.items.some(i => r.permissions.includes(`${i.code}.VIEW`)));
    return areas.length ? `People with this role can work in: ${areas.map(m => m.name).join(', ')}.` : 'People with this role cannot see anything yet.';
  });

  async ngOnInit(): Promise<void> {
    await this.attempt(async () => {
      this.catalogue.set(await firstValueFrom(this.http.get<Section[]>('/api/menu-catalogue')));
      await this.reload();
      const match = this.roles().find(r => r.name === this.route.snapshot.queryParamMap.get('q'));
      if (match) this.select(match);
    });
  }

  select(r: Role | null): void {
    this.open.set(new Set());
    this.role.set(r
      ? { ...r, menus: [...r.menus], permissions: [...r.permissions] }
      : { name: '', description: '', systemRole: false, thisCompanyOnly: false, menus: [], permissions: [] });
  }

  expand(id: number): void {
    const next = new Set(this.open());
    if (!next.delete(id)) next.add(id);
    this.open.set(next);
  }

  ordered(item: Item): string[] {
    return [...item.actions].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  }

  has(item: Item, action: string): boolean {
    return this.role()!.permissions.includes(`${item.code}.${action}`);
  }

  level(module: Module): string {
    const all = module.items.flatMap(i => i.actions.map(a => `${i.code}.${a}`));
    const held = all.filter(p => this.role()!.permissions.includes(p));
    if (!held.length) return 'No access';
    if (held.length === all.length) return 'Everything';
    return held.every(p => p.endsWith('.VIEW')) ? 'View only' : 'Some';
  }

  set(module: Module, level: 'none' | 'view' | 'all'): void {
    const permissions = new Set(this.role()!.permissions);
    for (const item of module.items) {
      item.actions.forEach(a => permissions.delete(`${item.code}.${a}`));
      if (level !== 'none') (level === 'all' ? item.actions : ['VIEW']).forEach(a => permissions.add(`${item.code}.${a}`));
    }
    this.update(module, permissions);
  }

  /** Doing anything on a screen needs seeing it; unticking "open" removes the rest. */
  toggle(module: Module, item: Item, action: string): void {
    const permissions = new Set(this.role()!.permissions);
    const code = `${item.code}.${action}`;
    if (permissions.has(code)) (action === 'VIEW' ? item.actions : [action]).forEach(a => permissions.delete(`${item.code}.${a}`));
    else permissions.add(code).add(`${item.code}.VIEW`);
    this.update(module, permissions);
  }

  /** The main menu is given exactly when something under it is. */
  private update(module: Module, permissions: Set<string>): void {
    const used = module.items.some(i => i.actions.some(a => permissions.has(`${i.code}.${a}`)));
    const menus = this.role()!.menus.filter(id => id !== module.id);
    if (used) menus.push(module.id);
    this.role.set({ ...this.role()!, menus, permissions: [...permissions] });
  }

  async save(): Promise<void> {
    const { id, name, description, menus, permissions, thisCompanyOnly } = this.role()!;
    const body = { name, description, menus, permissions, thisCompanyOnly };
    await this.attempt(async () => {
      await firstValueFrom(id ? this.http.put(`/api/roles/${id}`, body) : this.http.post('/api/roles', body));
      this.role.set(null);
      this.toast.success('Role saved. Give it to people under Branch Access.');
      await this.reload();
      await this.session.load();
    });
  }

  async remove(): Promise<void> {
    if (!confirm('Delete this role?')) return;
    await this.attempt(async () => {
      await firstValueFrom(this.http.delete(`/api/roles/${this.role()!.id}`));
      this.role.set(null);
      await this.reload();
    });
  }

  private async reload(): Promise<void> {
    this.roles.set(await firstValueFrom(this.http.get<Role[]>('/api/roles')));
  }

  private async attempt(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
