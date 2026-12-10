import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Group { id: number; name: string; status: string; meetingDay: string | null; branch: string; officer: string | null; members: number; loans: number; principal: number; arrears: number }
interface Member { clientId: number; name: string; phone: string | null; role: string; joined: string; owed: number }
interface GroupLoan { id: number; number: string; client: string; status: string; amount: number; currencyCode: string; principal: number; days: number; arrears: number }
interface Detail extends Omit<Group, "members" | "loans"> { notes: string | null; members: Member[]; loans: GroupLoan[] }
interface Client { id: number; fullName: string; status: string }

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

/** Borrowers who meet and are followed together. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Borrower groups</h1>
        <p class="text-slate-500">Groups of clients who meet, with one officer, whose loans are followed together</p></div></div>

      @if (canCreate) {
        <section class="section">
          <h2>New group</h2>
          <div class="flex flex-wrap items-end gap-2">
            <label><span class="label">Name *</span><input class="input !w-56" name="gname" [(ngModel)]="form.name" maxlength="120" /></label>
            <label><span class="label">Meets on</span><select class="input !w-40" name="gday" [(ngModel)]="form.meetingDay"><option [ngValue]="null">No fixed day</option>@for (d of days; track d) { <option [value]="d">{{ d.charAt(0) + d.slice(1).toLowerCase() }}</option> }</select></label>
            <label class="grow"><span class="label">Notes</span><input class="input" name="gnotes" [(ngModel)]="form.notes" maxlength="250" /></label>
            <button class="btn" [disabled]="busy() || !form.name.trim()" (click)="create()">Create</button>
          </div>
          <p class="hint mt-1">The group is created in the branch you are working in, and you become its officer.</p>
        </section>
      }

      <section class="section overflow-x-auto">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head"><tr><th class="p-2">Group</th><th class="p-2">Branch</th><th class="p-2">Officer</th><th class="p-2">Meets</th><th class="p-2 text-right">Members</th><th class="p-2 text-right">Loans</th><th class="p-2 text-right">Owed</th><th class="p-2 text-right">In arrears</th></tr></thead>
          <tbody>
            @for (g of groups(); track g.id) {
              <tr class="cursor-pointer border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800" (click)="open(g.id)">
                <td class="p-2 font-medium text-[var(--primary)]">{{ g.name }}@if (g.status === 'CLOSED') { <span class="badge ml-2">Closed</span> }</td><td class="p-2">{{ g.branch }}</td><td class="p-2">{{ g.officer }}</td>
                <td class="p-2">{{ g.meetingDay }}</td><td class="p-2 text-right">{{ g.members }}</td><td class="p-2 text-right">{{ g.loans }}</td>
                <td class="p-2 text-right">{{ g.principal | number: '1.2-2' }}</td><td class="p-2 text-right" [class.text-red-600]="g.arrears">{{ g.arrears | number: '1.2-2' }}</td>
              </tr>
            } @empty { <tr><td colspan="8" class="p-4 text-center text-slate-500">No groups yet.</td></tr> }
          </tbody>
        </table>
      </section>

      @if (detail(); as d) {
        <section class="section">
          <div class="mb-2 flex items-center gap-2"><h2 class="mr-auto">{{ d.name }}</h2>
            @if (canDelete && !d.loans.length) { <button class="btn-light" (click)="remove(d)">Delete group</button> }
            <button class="btn-light" (click)="detail.set(null)">Close</button></div>
          @if (d.notes) { <p class="mb-2 text-slate-500">{{ d.notes }}</p> }
          <h3 class="font-semibold">Members</h3>
          <table class="mb-3 w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Name</th><th class="p-2">Role</th><th class="p-2">Phone</th><th class="p-2 text-right">Owes in all</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (m of d.members; track m.clientId) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ m.name }}</td><td class="p-2">{{ m.role }}</td><td class="p-2">{{ m.phone }}</td>
                  <td class="p-2 text-right">{{ m.owed | number: '1.2-2' }}</td><td class="p-2 text-right">@if (canEdit) { <button class="btn-light" (click)="drop(d, m)">Remove</button> }</td></tr>
              } @empty { <tr><td colspan="5" class="p-3 text-slate-500">No members yet.</td></tr> }
            </tbody>
          </table>
          @if (canEdit && d.status === 'ACTIVE') {
            <div class="mb-4 flex flex-wrap items-end gap-2">
              <label><span class="label">Add a client</span><select class="input !w-64" name="addc" [(ngModel)]="add.clientId">@for (c of clients(); track c.id) { <option [ngValue]="c.id">{{ c.fullName }}</option> }</select></label>
              <label><span class="label">Role</span><select class="input !w-36" name="addr" [(ngModel)]="add.role"><option value="MEMBER">Member</option><option value="CHAIR">Chair</option><option value="TREASURER">Treasurer</option></select></label>
              <button class="btn" [disabled]="busy() || !add.clientId" (click)="join(d)">Add</button>
            </div>
          }
          <h3 class="font-semibold">Loans of the group</h3>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head"><tr><th class="p-2">Loan</th><th class="p-2">Client</th><th class="p-2">Status</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Owed</th><th class="p-2 text-right">Days late</th></tr></thead>
            <tbody>
              @for (l of d.loans; track l.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2"><a [routerLink]="['/lending/applications', l.id]" class="text-[var(--primary)]">{{ l.number }}</a></td><td class="p-2">{{ l.client }}</td><td class="p-2">{{ l.status }}</td>
                  <td class="p-2 text-right">{{ l.currencyCode }} {{ l.amount | number: '1.2-2' }}</td><td class="p-2 text-right">{{ l.principal | number: '1.2-2' }}</td><td class="p-2 text-right" [class.text-red-600]="l.days">{{ l.days || '' }}</td></tr>
              } @empty { <tr><td colspan="6" class="p-3 text-slate-500">No loans yet. Put a loan in the group from the loan's own page.</td></tr> }
            </tbody>
          </table>
        </section>
      }
    </div>
  `,
})
export class Groups implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly canCreate = this.session.can('LON.GROUP.CREATE');
  readonly canEdit = this.session.can('LON.GROUP.EDIT');
  readonly canDelete = this.session.can('LON.GROUP.DELETE');
  readonly days = DAYS;
  readonly groups = signal<Group[]>([]);
  readonly detail = signal<Detail | null>(null);
  readonly clients = signal<Client[]>([]);
  readonly busy = signal(false);
  form = { name: '', meetingDay: null as string | null, notes: '' };
  add = { clientId: null as number | null, role: 'MEMBER' };

  async ngOnInit(): Promise<void> {
    await this.run(async () => {
      this.groups.set(await firstValueFrom(this.http.get<Group[]>('/api/lending/groups')));
      if (this.canEdit) {
        const page = await firstValueFrom(this.http.get<{ items: Client[] }>('/api/lending/clients', { params: { size: 200, f_status: 'APPROVED' } }));
        this.clients.set(page.items);
      }
    });
  }

  create(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ id: number }>('/api/lending/groups', this.form));
      this.form = { name: '', meetingDay: null, notes: '' };
      await this.ngOnInit();
      await this.open(r.id);
    });
  }

  async open(id: number): Promise<void> {
    await this.run(async () => this.detail.set(await firstValueFrom(this.http.get<Detail>(`/api/lending/groups/${id}`))));
  }

  join(d: Detail): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/lending/groups/${d.id}/members`, this.add));
      this.add = { clientId: null, role: 'MEMBER' };
      await this.open(d.id);
      this.groups.set(await firstValueFrom(this.http.get<Group[]>('/api/lending/groups')));
    });
  }

  drop(d: Detail, m: Member): Promise<void> | void {
    if (!confirm(`Remove ${m.name} from the group?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/lending/groups/${d.id}/members/${m.clientId}`));
      await this.open(d.id);
    });
  }

  remove(d: Detail): Promise<void> | void {
    if (!confirm(`Delete the group ${d.name}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/lending/groups/${d.id}`));
      this.detail.set(null);
      await this.ngOnInit();
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
