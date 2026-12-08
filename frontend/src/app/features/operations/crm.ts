import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Screen } from './base';

interface Lead { id: number; name: string; contact: string | null; phone: string | null; email: string | null; source: string | null; status: string; notes: string | null; partyId: number | null; createdOn: string }
interface Opportunity { id: number; title: string; leadId: number | null; partyId: number | null; who: string; stage: string; amount: number; probability: number; expectedClose: string | null }
interface Activity { id: number; kind: string; subject: string; dueDate: string; done: number | boolean; outcome: string | null; owner: string; about: string | null }

const NAMES: Record<string, string> = { PROSPECT: 'Prospect', PROPOSAL: 'Proposal', NEGOTIATION: 'Negotiation', WON: 'Won', LOST: 'Lost' };

/** The pipeline, the leads and the follow-ups: one screen, three views. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head">
      <div class="mr-auto"><h1 class="text-2xl font-bold">{{ view === 'pipeline' ? 'Sales pipeline' : view === 'leads' ? 'Leads' : 'Follow-ups' }}</h1>
        <p class="text-slate-500">{{ view === 'pipeline' ? 'Drag a card to move it along' : view === 'leads' ? 'People who might become customers' : 'Calls, visits and tasks that are due' }}</p></div>
      @if (view !== 'activities' && can(view === 'leads' ? 'CRM.LEAD.CREATE' : 'CRM.PIPELINE.CREATE')) { <button class="btn" (click)="adding.set(!adding())">+ New {{ view === 'leads' ? 'lead' : 'opportunity' }}</button> }
    </div>

    @if (view === 'pipeline') {
      @if (adding()) {
        <form class="card mb-4 flex flex-wrap items-end gap-2" (ngSubmit)="addOpportunity()">
          <label class="min-w-48 flex-1"><span class="label">What is it</span><input class="input" name="title" [(ngModel)]="deal.title" required maxlength="150" /></label>
          <label><span class="label">Lead</span><select class="input !w-48" name="lead" [(ngModel)]="deal.leadId"><option [ngValue]="null">—</option>@for (l of leads(); track l.id) { <option [ngValue]="l.id">{{ l.name }}</option> }</select></label>
          <label><span class="label">or customer</span><select class="input !w-48" name="party" [(ngModel)]="deal.partyId"><option [ngValue]="null">—</option>@for (c of customers(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
          <label><span class="label">Value</span><input type="number" step="any" min="0" class="input !w-32" name="amount" [(ngModel)]="deal.amount" required /></label>
          <label><span class="label">Chance %</span><input type="number" min="0" max="100" class="input !w-24" name="probability" [(ngModel)]="deal.probability" /></label>
          <label><span class="label">Expected</span><input type="date" class="input !w-auto" name="expected" [(ngModel)]="deal.expectedClose" /></label>
          <button class="btn" [disabled]="busy()">Add</button>
        </form>
      }
      <div class="mb-3 grid gap-3 sm:grid-cols-3">
        <div class="card"><div class="text-slate-500">Open value</div><div class="text-2xl font-bold">{{ totals().open | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Weighted by chance</div><div class="text-2xl font-bold">{{ totals().weighted | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Won</div><div class="text-2xl font-bold text-emerald-600">{{ totals().won | number: '1.2-2' }}</div></div>
      </div>
      <div class="grid items-start gap-3 md:grid-cols-5">
        @for (stage of stages(); track stage) {
          <div class="min-h-40 rounded-xl bg-slate-100 p-2 dark:bg-slate-800/60" (dragover)="$event.preventDefault()" (drop)="drop(stage)">
            <div class="mb-2 px-1 font-bold">{{ names[stage] }} <span class="badge">{{ inStage(stage).length }}</span></div>
            @for (o of inStage(stage); track o.id) {
              <div class="card mb-2 cursor-grab !p-3" draggable="true" (dragstart)="dragging = o">
                <div class="font-semibold">{{ o.title }}</div><div class="text-xs text-slate-500">{{ o.who }}</div>
                <div class="mt-1 flex justify-between text-sm"><span class="font-bold">{{ o.amount | number: '1.0-2' }}</span><span class="text-slate-400">{{ o.probability }}%</span></div>
                @if (o.expectedClose) { <div class="text-xs text-slate-400">by {{ o.expectedClose }}</div> }
                <select class="input mt-2 !py-1 text-xs" aria-label="Stage" [ngModel]="o.stage" (ngModelChange)="moveTo(o, $event)">@for (s of stages(); track s) { <option [value]="s">{{ names[s] }}</option> }</select>
                @if (o.partyId && can('AR.QUOTE.VIEW')) { <a class="mt-1 block text-xs text-[var(--primary)] underline" routerLink="/sales/quotations">Quotations →</a> }
              </div>
            }
          </div>
        }
      </div>
    }

    @if (writing(); as to) {
      <div class="modal-backdrop">
        <form class="modal max-w-xl" role="dialog" aria-modal="true" aria-label="Email" (ngSubmit)="sendEmail()">
          <div class="modal-head"><h2 class="mr-auto text-xl font-bold">Email {{ to.name }}</h2><button type="button" class="modal-close" aria-label="Close" (click)="writing.set(null)">×</button></div>
          <div class="space-y-3 px-6 py-5">
            <p class="text-slate-500">To {{ to.email }}, from your company's email</p>
            <label class="block"><span class="label">Subject</span><input class="input" name="subject" [(ngModel)]="message.subject" required maxlength="200" /></label>
            <label class="block"><span class="label">Message</span><textarea class="input" rows="9" name="text" [(ngModel)]="message.text" required maxlength="5000"></textarea></label>
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="writing.set(null)">Cancel</button><button class="btn" [disabled]="busy()">Send</button></div>
        </form>
      </div>
    }
    @if (view === 'leads') {
      @if (adding()) {
        <form class="card mb-4 grid gap-2 sm:grid-cols-3" (ngSubmit)="addLead()">
          <label><span class="label">Name or business</span><input class="input" name="lname" [(ngModel)]="lead.name" required maxlength="150" /></label>
          <label><span class="label">Contact person</span><input class="input" name="contact" [(ngModel)]="lead.contact" /></label>
          <label><span class="label">Phone</span><input class="input" name="phone" [(ngModel)]="lead.phone" /></label>
          <label><span class="label">Email</span><input type="email" class="input" name="lemail" [(ngModel)]="lead.email" /></label>
          <label><span class="label">Where from</span><input class="input" name="source" [(ngModel)]="lead.source" placeholder="Referral, walk-in…" /></label>
          <label class="sm:col-span-3"><span class="label">Notes</span><textarea class="input" rows="2" name="notes" [(ngModel)]="lead.notes" maxlength="1000"></textarea></label>
          <div class="sm:col-span-3 text-right"><button class="btn" [disabled]="busy()">Add lead</button></div>
        </form>
      }
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Lead</th><th class="px-3 py-2">Contact</th><th class="px-3 py-2">Source</th><th class="px-3 py-2">Added</th><th class="px-3 py-2">Status</th><th class="px-3 py-2"></th></tr></thead>
          <tbody>
            @for (l of leads(); track l.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-3 py-2"><div class="font-medium">{{ l.name }}</div><div class="text-xs text-slate-400">{{ l.notes }}</div></td>
                <td class="px-3 py-2">{{ l.contact }} <div class="text-xs text-slate-500">{{ l.phone }} {{ l.email }}</div></td><td class="px-3 py-2">{{ l.source }}</td><td class="px-3 py-2">{{ l.createdOn }}</td>
                <td class="px-3 py-2">
                  @if (l.status === 'CONVERTED') { <span class="badge badge-green">Customer</span> }
                  @else { <select class="input !w-36 !py-1" aria-label="Status" [ngModel]="l.status" [disabled]="!can('CRM.LEAD.EDIT')" (ngModelChange)="status(l, $event)"><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="QUALIFIED">Qualified</option><option value="LOST">Lost</option></select> }
                </td>
                <td class="px-3 py-1.5 text-right whitespace-nowrap">
                  @if (l.email && can('CRM.LEAD.EDIT')) { <button class="btn-light !py-1" (click)="writing.set(l); message = { subject: '', text: 'Dear ' + (l.contact || l.name) + ',\n\n' }">Email</button> }
                  @if (can('CRM.ACTIVITY.CREATE')) { <button class="btn-light !py-1" (click)="follow(l)">Follow up</button> }
                  @if (l.status !== 'CONVERTED' && can('CRM.LEAD.EDIT') && can('AR.CUSTOMER.CREATE')) { <button class="btn-light !py-1" (click)="convert(l)">Make customer</button> }
                </td>
              </tr>
            } @empty { <tr><td colspan="6" class="px-3 py-10 text-center text-slate-400">No leads yet</td></tr> }
          </tbody>
        </table>
      </div>
    }

    @if (view === 'activities') {
      <div class="card mb-4 flex flex-wrap items-center gap-2">
        <span class="mr-auto text-slate-500">See your follow-ups in Google Calendar, Outlook or your phone</span>
        <button class="btn-light" (click)="downloadCalendar()">Download calendar file</button>
        <button class="btn-light" (click)="calendarLink()">Get subscription address</button>
        @if (feed()) { <input class="input" readonly aria-label="Calendar address" [value]="feed()" (focus)="$any($event.target).select()" />
          <span class="w-full text-xs text-slate-400">Add it as a calendar "from URL". Anyone with this address can read your follow-ups; getting a new one switches the old one off.</span> }
      </div>
      @if (can('CRM.ACTIVITY.CREATE')) {
        <form class="card mb-4 flex flex-wrap items-end gap-2" (ngSubmit)="addActivity()">
          <label><span class="label">Kind</span><select class="input !w-32" name="kind" [(ngModel)]="task.kind"><option value="CALL">Call</option><option value="MEETING">Meeting</option><option value="EMAIL">Email</option><option value="VISIT">Visit</option><option value="TASK">Task</option></select></label>
          <label class="min-w-48 flex-1"><span class="label">What to do</span><input class="input" name="subject" [(ngModel)]="task.subject" required maxlength="200" /></label>
          <label><span class="label">Lead</span><select class="input !w-48" name="alead" [(ngModel)]="task.leadId"><option [ngValue]="null">—</option>@for (l of leads(); track l.id) { <option [ngValue]="l.id">{{ l.name }}</option> }</select></label>
          <label><span class="label">Due</span><input type="date" class="input !w-auto" name="due" [(ngModel)]="task.dueDate" required /></label>
          <button class="btn" [disabled]="busy()">Add</button>
        </form>
      }
      <div class="card !p-0">
        @for (a of activities(); track a.id) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-2.5 last:border-0 dark:border-slate-800" [class.opacity-60]="a.done">
            <span class="badge" [class]="!a.done && a.dueDate < today ? 'badge-red' : !a.done && a.dueDate === today ? 'badge-amber' : ''">{{ a.dueDate }}</span>
            <span class="w-20 text-xs text-slate-400">{{ a.kind }}</span>
            <span class="mr-auto"><span class="font-medium">{{ a.subject }}</span> <span class="text-slate-500">{{ a.about }}</span>@if (a.outcome) { <span class="block text-xs text-slate-400">{{ a.outcome }}</span> }</span>
            @if (!a.done && can('CRM.ACTIVITY.EDIT')) { <button class="btn-light !py-1" (click)="finish(a)">Done</button> }
          </div>
        } @empty { <p class="py-10 text-center text-slate-400">Nothing to follow up</p> }
      </div>
    }
  `,
})
export class Crm extends Screen implements OnInit {
  readonly view: 'pipeline' | 'leads' | 'activities' = inject(ActivatedRoute).snapshot.data['view'];
  readonly names = NAMES;
  readonly leads = signal<Lead[]>([]);
  readonly opportunities = signal<Opportunity[]>([]);
  readonly customers = signal<{ id: number; name: string }[]>([]);
  readonly stages = signal<string[]>([]);
  readonly activities = signal<Activity[]>([]);
  readonly adding = signal(false);
  readonly writing = signal<Lead | null>(null);
  readonly feed = signal('');
  message = { subject: '', text: '' };
  readonly totals = computed(() => {
    const open = this.opportunities().filter(o => o.stage !== 'WON' && o.stage !== 'LOST');
    return {
      open: open.reduce((t, o) => t + o.amount, 0),
      weighted: open.reduce((t, o) => t + (o.amount * o.probability) / 100, 0),
      won: this.opportunities().filter(o => o.stage === 'WON').reduce((t, o) => t + o.amount, 0),
    };
  });
  dragging: Opportunity | null = null;
  lead = this.blankLead();
  deal = this.blankDeal();
  task = { kind: 'CALL', subject: '', dueDate: this.today, leadId: null as number | null };

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      this.leads.set(await this.get<Lead[]>('/api/crm/leads'));
      if (this.view === 'pipeline') {
        const found = await this.get<{ opportunities: Opportunity[]; customers: { id: number; name: string }[]; stages: string[] }>('/api/crm/opportunities');
        this.opportunities.set(found.opportunities);
        this.customers.set(found.customers);
        this.stages.set(found.stages);
      }
      if (this.view === 'activities') this.activities.set(await this.get<Activity[]>('/api/crm/activities'));
    });
  }

  private blankLead() {
    return { name: '', contact: '', phone: '', email: '', source: '', notes: '' };
  }

  private blankDeal() {
    return { title: '', leadId: null as number | null, partyId: null as number | null, stage: 'PROSPECT', amount: null as number | null, probability: 50, expectedClose: null as string | null };
  }

  inStage(stage: string): Opportunity[] {
    return this.opportunities().filter(o => o.stage === stage);
  }

  async addOpportunity(): Promise<void> {
    if (await this.send('post', '/api/crm/opportunities', this.deal)) {
      this.deal = this.blankDeal();
      this.adding.set(false);
    }
  }

  moveTo(o: Opportunity, stage: string): void {
    if (o.stage === stage || !this.can('CRM.PIPELINE.EDIT')) return;
    const { id, who, ...body } = o;
    this.send('put', `/api/crm/opportunities/${id}`, { ...body, stage }, `Moved to ${NAMES[stage]}`);
  }

  drop(stage: string): void {
    if (this.dragging) this.moveTo(this.dragging, stage);
    this.dragging = null;
  }

  async addLead(): Promise<void> {
    if (await this.send('post', '/api/crm/leads', { ...this.lead, email: this.lead.email || null })) {
      this.lead = this.blankLead();
      this.adding.set(false);
    }
  }

  status(l: Lead, status: string): void {
    this.send('put', `/api/crm/leads/${l.id}`, { ...l, status });
  }

  convert(l: Lead): void {
    if (confirm(`Make ${l.name} a customer?`)) this.send('post', `/api/crm/leads/${l.id}/convert`, {}, 'Added to customers');
  }

  follow(l: Lead): void {
    const subject = prompt(`What is to be done for ${l.name}?`, 'Call back');
    if (subject) this.send('post', '/api/crm/activities', { kind: 'CALL', subject, dueDate: this.today, leadId: l.id }, 'Added to follow-ups');
  }

  async sendEmail(): Promise<void> {
    if (await this.send('post', `/api/crm/leads/${this.writing()!.id}/email`, this.message, 'Sent')) this.writing.set(null);
  }

  downloadCalendar(): void {
    this.http.get('/api/crm/calendar.ics', { responseType: 'blob' }).subscribe({
      next: file => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(file);
        link.download = 'follow-ups.ics';
        link.click();
        URL.revokeObjectURL(link.href);
      },
      error: () => this.toast.error('The calendar could not be made'),
    });
  }

  calendarLink(): void {
    this.http.post<{ path: string }>('/api/crm/calendar-link', {}).subscribe({
      next: r => this.feed.set(location.origin + r.path),
      error: () => this.toast.error('The address could not be made'),
    });
  }

  async addActivity(): Promise<void> {
    if (await this.send('post', '/api/crm/activities', this.task)) this.task.subject = '';
  }

  finish(a: Activity): void {
    const outcome = prompt('How did it go?', '');
    if (outcome !== null) this.send('post', `/api/crm/activities/${a.id}/done`, { outcome }, 'Done');
  }
}
