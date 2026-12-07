import { DatePipe, KeyValuePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface Row { id: number; signedIn: string; name: string | null; email: string; result: string; duration: number; device: string; ip: string; location: string; newDevice: boolean; newPlace: boolean; current: boolean; canEnd: boolean }
interface Detail { signIn: Row; typed: string; lastActivity: string; signedOut: string | null; forwardedFor: string | null; isp: string | null; latitude: number | null; longitude: number | null; accuracy: number | null; locationSource: string | null; deviceId: string; fingerprint: string; userAgent: string; device: Record<string, string>; screens: { opened: string; title: string; address: string; activeSeconds: number }[]; changes: { at: string; action: string; record: string; details: string }[] }
interface Pattern { name: string | null; email: string; successes: number; failures: number; devices: number; addresses: number; places: number; newDevices: number; newPlaces: number; seconds: number; last: string }
interface Usage { label: string; count: number; users: number; seconds: number }

const LABELS: Record<string, string> = { screen: 'Screen', window: 'Window', timezone: 'Time zone', language: 'Language', platform: 'Platform', processors: 'Processors', memory: 'Memory (GB)', touch: 'Touch points', connection: 'Connection', model: 'Model', platformVersion: 'System version' };

@Component({
  imports: [FormsModule, DatePipe, KeyValuePipe, Icon, Pager],
  host: { '(document:keydown.escape)': 'detail.set(null)' },
  template: `
    <div class="page-head">
      <app-icon name="key" class="!h-8 !w-8 text-indigo-500" />
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Login history</h1>
        <p class="text-slate-500">Who signed in, from where, on what, and what they did</p>
      </div>
      @for (t of tabs; track t.key) { <button [class]="tab() === t.key ? 'btn' : 'btn-light'" (click)="show(t.key)">{{ t.label }}</button> }
    </div>

    <div class="card mb-4 flex flex-wrap items-end gap-3">
      <input class="input min-w-64 flex-1" placeholder="Search name, IP, town, browser, device" aria-label="Search sign-ins" [(ngModel)]="query" (ngModelChange)="search()" />
      <select class="input !w-48" aria-label="Result" [(ngModel)]="result" (ngModelChange)="apply()">
        <option value="">All results</option><option value="SUCCESS">Successful</option><option value="FAILED">Failed</option><option value="BLOCKED">Blocked</option>
      </select>
      <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="apply()" /></label>
      <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="apply()" /></label>
      <label class="flex items-center gap-2 pb-2"><input type="checkbox" [(ngModel)]="unusual" (change)="apply()" /> Only unusual: new device, new place or failed</label>
    </div>

    @switch (tab()) {
      @case ('signins') {
        <div class="card overflow-x-auto !p-0">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Signed in</th><th class="px-4 py-3">Who</th><th class="px-4 py-3">Result</th><th class="px-4 py-3">Duration</th><th class="px-4 py-3">Device</th><th class="px-4 py-3">IP address</th><th class="px-4 py-3">Location</th><th></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40">
                  <td class="px-4 py-2.5 whitespace-nowrap">{{ r.signedIn | date: 'dd MMM yyyy HH:mm:ss' }}</td>
                  <td class="px-4 py-2.5"><div class="font-semibold">{{ r.name ?? r.email }}</div><div class="text-xs text-slate-400">{{ r.email }}</div></td>
                  <td class="px-4 py-2.5">
                    <span class="badge whitespace-nowrap" [class]="colour(r.result)">{{ r.result }}</span>
                    @if (r.current) { <span class="badge mt-1 block w-fit bg-sky-100! text-sky-700!">This session</span> }
                    @if (r.newDevice) { <span class="badge badge-amber mt-1 block w-fit">New device</span> }
                    @if (r.newPlace) { <span class="badge badge-amber mt-1 block w-fit">New place</span> }
                  </td>
                  <td class="px-4 py-2.5 whitespace-nowrap">{{ r.result.startsWith('Failed') || r.result.startsWith('Blocked') ? '–' : duration(r.duration) }}</td>
                  <td class="px-4 py-2.5">{{ r.device }}</td>
                  <td class="px-4 py-2.5">{{ r.ip }}</td>
                  <td class="px-4 py-2.5">{{ r.location }}</td>
                  <td class="px-3 text-right whitespace-nowrap">
                    <button class="action" title="View details" aria-label="View details" (click)="open(r)"><app-icon name="eye" /></button>
                    @if (r.canEnd) { <button class="action !text-red-600" title="Sign this device out" aria-label="Sign this device out" (click)="end(r)"><app-icon name="power" /></button> }
                  </td>
                </tr>
              } @empty { <tr><td colspan="8" class="px-4 py-12 text-center text-slate-400">No sign-ins match</td></tr> }
            </tbody>
          </table>
          <app-pager class="block border-t border-slate-200 p-3 dark:border-slate-800" [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" />
        </div>
      }
      @case ('patterns') {
        <div class="card overflow-x-auto !p-0">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">User</th><th class="px-4 py-3">Sign-ins</th><th class="px-4 py-3">Failures</th><th class="px-4 py-3">Devices</th><th class="px-4 py-3">Addresses</th><th class="px-4 py-3">Places</th><th class="px-4 py-3">Unusual</th><th class="px-4 py-3">Time signed in</th><th class="px-4 py-3">Last</th></tr></thead>
            <tbody>
              @for (p of patterns(); track p.email) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-4 py-2.5"><div class="font-semibold">{{ p.name ?? p.email }}</div><div class="text-xs text-slate-400">{{ p.email }}</div></td>
                  <td class="px-4 py-2.5">{{ p.successes }}</td><td class="px-4 py-2.5" [class.text-red-600]="p.failures">{{ p.failures }}</td><td class="px-4 py-2.5">{{ p.devices }}</td><td class="px-4 py-2.5">{{ p.addresses }}</td><td class="px-4 py-2.5">{{ p.places }}</td>
                  <td class="px-4 py-2.5">{{ p.newDevices }} new devices, {{ p.newPlaces }} new places</td><td class="px-4 py-2.5">{{ duration(p.seconds) }}</td><td class="px-4 py-2.5 whitespace-nowrap">{{ p.last | date: 'dd MMM HH:mm' }}</td>
                </tr>
              } @empty { <tr><td colspan="9" class="px-4 py-12 text-center text-slate-400">Nothing to show</td></tr> }
            </tbody>
          </table>
        </div>
      }
      @case ('usage') {
        <div class="grid items-start gap-4 lg:grid-cols-2">
          @for (g of usage() | keyvalue: unsorted; track g.key) {
            <div class="card !p-0">
              <h2 class="px-4 py-3 font-bold">{{ g.key }}</h2>
              <table class="w-full text-left">
                <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-2">Name</th><th class="px-4 py-2 text-right">{{ g.key === 'Screens' ? 'Visits' : 'Sign-ins' }}</th><th class="px-4 py-2 text-right">Users</th><th class="px-4 py-2 text-right">Time</th></tr></thead>
                <tbody>@for (u of g.value; track u.label) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-4 py-2">{{ u.label }}</td><td class="px-4 py-2 text-right">{{ u.count }}</td><td class="px-4 py-2 text-right">{{ u.users }}</td><td class="px-4 py-2 text-right">{{ duration(u.seconds) }}</td></tr> }</tbody>
              </table>
            </div>
          }
        </div>
      }
    }

    @if (detail(); as d) {
      <div class="modal-backdrop" (click)="detail.set(null)">
        <div class="modal max-w-5xl" role="dialog" aria-modal="true" aria-label="Sign-in details" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="key" class="!h-6 !w-6" /></span>
            <div class="mr-auto min-w-0">
              <h2 class="text-xl font-bold">Sign-in details</h2>
              <p class="truncate text-xs text-white/70">{{ d.signIn.name ?? d.signIn.email }} · {{ d.signIn.signedIn | date: 'dd MMM yyyy HH:mm' }}</p>
            </div>
            <span class="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-700">{{ d.signIn.result }}</span>
            <button class="modal-close" aria-label="Close" (click)="detail.set(null)"><app-icon name="x" class="!h-5 !w-5" /></button>
          </div>
          <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div class="grid gap-4 md:grid-cols-2">
              <div class="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 class="mb-2 font-bold">Sign-in</h3>
                <p><span class="text-slate-500">User:</span> {{ d.signIn.name ?? '—' }}</p>
                <p><span class="text-slate-500">Typed to sign in:</span> {{ d.typed }}</p>
                <p><span class="text-slate-500">Result:</span> {{ d.signIn.result }}</p>
                <p><span class="text-slate-500">Signed in:</span> {{ d.signIn.signedIn | date: 'dd MMM yyyy HH:mm:ss' }}</p>
                <p><span class="text-slate-500">Last activity:</span> {{ d.lastActivity ? (d.lastActivity | date: 'dd MMM yyyy HH:mm:ss') : '–' }}</p>
                <p><span class="text-slate-500">Signed out:</span> {{ d.signedOut ? (d.signedOut | date: 'dd MMM yyyy HH:mm:ss') : '–' }}</p>
                <p><span class="text-slate-500">Duration:</span> {{ duration(d.signIn.duration) }}</p>
              </div>
              <div class="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 class="mb-2 font-bold">Place</h3>
                <p><span class="text-slate-500">IP address:</span> {{ d.signIn.ip }}</p>
                @if (d.forwardedFor) { <p><span class="text-slate-500">Forwarded for:</span> {{ d.forwardedFor }}</p> }
                <p><span class="text-slate-500">Location:</span> {{ d.signIn.location }}</p>
                <p><span class="text-slate-500">Source:</span> {{ source(d) }}</p>
                <p><span class="text-slate-500">Internet provider:</span> {{ d.isp ?? 'Not known' }}</p>
                @if (d.latitude !== null) { <a class="font-semibold underline" target="_blank" rel="noopener noreferrer" [href]="'https://www.google.com/maps?q=' + d.latitude + ',' + d.longitude">Open on a map</a> }
              </div>
            </div>
            <div class="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <h3 class="mb-2 font-bold">Device</h3>
              <p>{{ d.signIn.device }}</p>
              <div class="mt-1 grid gap-x-6 sm:grid-cols-2">
                @for (f of d.device | keyvalue; track f.key) { <p><span class="text-slate-500">{{ labels[f.key] ?? f.key }}:</span> {{ f.value }}</p> }
              </div>
              <p class="mt-1 break-all"><span class="text-slate-500">Device id:</span> {{ d.deviceId }}</p>
              <p class="break-all"><span class="text-slate-500">Fingerprint:</span> {{ d.fingerprint ?? '–' }}</p>
              <p class="mt-1 text-xs break-all text-slate-400">{{ d.userAgent }}</p>
            </div>
            <div>
              <h3 class="mb-2 font-bold">Screens opened and active time ({{ d.screens.length }})</h3>
              <table class="w-full text-left text-xs">
                <thead class="text-slate-500"><tr><th class="py-1">Opened</th><th>Screen</th><th>Address</th><th class="text-right">Active time</th></tr></thead>
                <tbody>@for (s of d.screens; track $index) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1.5">{{ s.opened | date: 'dd MMM HH:mm:ss' }}</td><td>{{ s.title }}</td><td>{{ s.address }}</td><td class="text-right">{{ duration(s.activeSeconds) }}</td></tr> }</tbody>
              </table>
            </div>
            <div>
              <h3 class="mb-2 font-bold">Changes made in this session ({{ d.changes.length }})</h3>
              <table class="w-full text-left text-xs">
                <thead class="text-slate-500"><tr><th class="py-1">When</th><th>Action</th><th>Record</th><th>Details</th></tr></thead>
                <tbody>@for (c of d.changes; track $index) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1.5 whitespace-nowrap">{{ c.at | date: 'dd MMM HH:mm:ss' }}</td><td>{{ c.action }}</td><td>{{ c.record }}</td><td class="break-all">{{ c.details }}</td></tr> }</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class SignIns implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly labels = LABELS;
  readonly tabs = [{ key: 'signins', label: 'Sign-ins' }, { key: 'patterns', label: 'Patterns by user' }, { key: 'usage', label: 'Usage reports' }];
  readonly tab = signal('signins');
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(inject(Session).pageSize);
  readonly patterns = signal<Pattern[]>([]);
  readonly usage = signal<Record<string, Usage[]>>({});
  readonly detail = signal<Detail | null>(null);
  readonly unsorted = () => 0;
  query = '';
  result = '';
  unusual = false;
  from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  to = today();
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.load();
  }

  show(key: string): void {
    this.tab.set(key);
    this.page.set(0);
    this.load();
  }

  search(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.apply(), 300);
  }

  apply(): void {
    this.page.set(0);
    this.load();
  }

  async load(): Promise<void> {
    const params = { q: this.query, result: this.result, unusual: this.unusual, from: this.from, to: this.to, page: this.page(), size: this.size() };
    await this.run(async () => {
      if (this.tab() === 'patterns') this.patterns.set(await firstValueFrom(this.http.get<Pattern[]>('/api/logins/patterns', { params })));
      else if (this.tab() === 'usage') this.usage.set(await firstValueFrom(this.http.get<Record<string, Usage[]>>('/api/logins/usage', { params })));
      else {
        const found = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>('/api/logins', { params }));
        this.rows.set(found.items);
        this.total.set(found.total);
      }
    });
  }

  async open(r: Row): Promise<void> {
    await this.run(async () => this.detail.set(await firstValueFrom(this.http.get<Detail>(`/api/logins/${r.id}`))));
  }

  async end(r: Row): Promise<void> {
    if (!confirm(`Sign ${r.name ?? r.email} out of that device?`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/logins/${r.id}/end`, {}));
      this.toast.success('Signed out');
      await this.load();
    });
  }

  duration(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours ? `${hours}h ${minutes}m` : `${minutes}m ${seconds % 60}s`;
  }

  colour(result: string): string {
    return result === 'Signed in now' ? 'badge-green' : result.startsWith('Failed') || result.startsWith('Blocked') ? 'badge-red' : '';
  }

  source(d: Detail): string {
    if (d.locationSource === 'browser') return `the user's browser${d.accuracy ? `, within about ${d.accuracy} m` : ''}`;
    return d.locationSource === 'ip' ? 'approximate, from the IP address' : 'none';
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
