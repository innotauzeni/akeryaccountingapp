import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { csvRecords, downloadCsv } from '../../shared/csv';
import { CrmDetail, Subject } from './crm-detail';
import { Screen } from './base';

interface Lead { id: number; name: string; contact: string | null; phone: string | null; email: string | null; source: string | null; status: string; notes: string | null; partyId: number | null; createdOn: string; owner: string | null; score: number | null; grade: string; scoreReasons: string[] }
interface Opportunity { id: number; title: string; leadId: number | null; partyId: number | null; who: string; stage: string; amount: number; probability: number; expectedClose: string | null; owner: string | null; lostReason: string | null; nextStep: string | null; quotationId: number | null; quotationNumber: string | null; idleDays: number; discountPercent: number; approvalStatus: string | null; lineCount: number }
interface Owner { email: string; name: string }
interface Waiting { id: number; title: string; who: string; amount: number; discountPercent: number; owner: string | null; items: number }
interface Duplicate { kind: string; id: number | null; name: string; phone: string | null; email: string | null; mine?: boolean }
interface Imported { added: number; skipped: { row: number; name: string; reason: string }[] }
const GRADES: Record<string, string> = { HOT: 'badge-red', WARM: 'badge-amber', COLD: '', CUSTOMER: 'badge-green', LOST: '' };
interface Activity { id: number; kind: string; subject: string; dueDate: string; done: number | boolean; outcome: string | null; owner: string; about: string | null }

const NAMES: Record<string, string> = { PROSPECT: 'Prospect', PROPOSAL: 'Proposal', NEGOTIATION: 'Negotiation', WON: 'Won', LOST: 'Lost' };

/** The pipeline, the leads and the follow-ups: one screen, three views. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink, CrmDetail],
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
          <label class="min-w-48"><span class="label">Next step</span><input class="input" name="nextStep" [(ngModel)]="deal.nextStep" maxlength="200" placeholder="Send the quote on Monday" /></label>
          <button class="btn" [disabled]="busy()">Add</button>
        </form>
      }
      @if (approvals().length) {
        <div class="card mb-3 border-amber-300">
          <h2 class="mb-2 font-bold">Discounts waiting for your approval</h2>
          @for (a of approvals(); track a.id) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
              <button class="mr-auto text-left" (click)="open('deal', a.id, a.title)"><span class="font-medium hover:underline">{{ a.title }}</span> <span class="ml-2 text-slate-500">{{ a.who }}</span>
                <span class="block text-xs text-slate-400">{{ a.items }} items · discount {{ a.discountPercent }}% · {{ a.owner }}</span></button>
              <span class="font-bold">{{ a.amount | number: '1.0-2' }}</span>
              <button class="btn" [disabled]="busy()" (click)="decide(a, true)">Approve</button><button class="btn-light" [disabled]="busy()" (click)="decide(a, false)">Refuse</button>
            </div>
          }
        </div>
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
                <button class="text-left font-semibold hover:underline" (click)="open('deal', o.id, o.title)">{{ o.title }}</button><div class="text-xs text-slate-500">{{ o.who }}</div>
                @if (o.approvalStatus === 'PENDING') { <span class="badge badge-amber mt-1">Discount waiting for approval</span> }
                @else if (o.approvalStatus === 'REJECTED') { <span class="badge badge-red mt-1">Discount refused</span> }
                @if (o.stage !== 'WON' && o.stage !== 'LOST') {
                  <div class="mt-1 flex flex-wrap gap-1">
                    @if (o.expectedClose && o.expectedClose < today) { <span class="badge badge-red">Late</span> }
                    @if (o.idleDays >= 14) { <span class="badge badge-amber">Quiet {{ o.idleDays }} days</span> }
                  </div>
                }
                @if (o.nextStep && o.stage !== 'WON' && o.stage !== 'LOST') { <div class="mt-1 text-xs text-slate-600 dark:text-slate-300">Next: {{ o.nextStep }}</div> }
                @if (o.stage === 'LOST' && o.lostReason) { <div class="mt-1 text-xs text-slate-500">Lost: {{ o.lostReason }}</div> }
                <div class="mt-1 flex justify-between text-sm"><span class="font-bold">{{ o.amount | number: '1.0-2' }}@if (o.lineCount) { <span class="ml-1 text-xs font-normal text-slate-400">{{ o.lineCount }} items</span> }</span><span class="text-slate-400">{{ o.probability }}%</span></div>
                @if (o.expectedClose) { <div class="text-xs text-slate-400">by {{ o.expectedClose }}</div> }
                <select class="input mt-2 !py-1 text-xs" aria-label="Stage" [ngModel]="o.stage" (ngModelChange)="moveTo(o, $event)">@for (s of stages(); track s) { <option [value]="s">{{ names[s] }}</option> }</select>
                @if (o.quotationNumber) { <a class="mt-1 block text-xs text-[var(--primary)] underline" routerLink="/sales/quotations">Quotation {{ o.quotationNumber }} →</a> }
                @else if (o.partyId && o.approvalStatus && o.approvalStatus !== 'APPROVED' && o.stage !== 'WON' && o.stage !== 'LOST') { <div class="mt-1 text-xs text-slate-400">Needs approval before it is quoted</div> }
                @else if (o.partyId && can('AR.QUOTE.CREATE') && can('CRM.PIPELINE.EDIT') && o.stage !== 'WON' && o.stage !== 'LOST') { <button class="btn-light mt-1 !py-0.5 text-xs" [disabled]="busy()" (click)="quote(o)">Make quotation</button> }
                @else if (!o.partyId && o.leadId && o.stage !== 'WON' && o.stage !== 'LOST') { <div class="mt-1 text-xs text-slate-400">Make the lead a customer to quote</div> }
                @if (owners().length && can('CRM.PIPELINE.EDIT') && o.stage !== 'WON' && o.stage !== 'LOST') { <select class="input mt-1 !py-1 text-xs" aria-label="Owner" [ngModel]="o.owner" (ngModelChange)="give('opportunities', o.id, $event)">@for (p of owners(); track p.email) { <option [value]="p.email">{{ p.name }}</option> }</select> }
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
    @if (opened(); as o) {
      <app-crm-detail [kind]="o.kind" [id]="o.id" [title]="o.title" [email]="o.email" [phone]="o.phone" (closed)="opened.set(null)" (changed)="load()" />
    }
    @if (importing()) {
      <div class="modal-backdrop">
        <div class="modal max-w-xl" role="dialog" aria-modal="true" aria-label="Import leads">
          <div class="modal-head"><h2 class="mr-auto text-xl font-bold">Import leads</h2><button type="button" class="modal-close" aria-label="Close" (click)="importing.set(false); imported.set(null)">×</button></div>
          <div class="space-y-3 px-6 py-5">
            <p class="text-slate-500">Choose a CSV file with the headings <b>name, contact, phone, email, source, notes</b>. Only name is needed. People you already have are skipped, not added twice.</p>
            <button class="btn-light" (click)="template()">Download a template</button>
            <input type="file" accept=".csv,text/csv" class="input" aria-label="CSV file" (change)="readFile($event)" />
            @if (rows().length) { <p>{{ rows().length }} rows ready.</p> }
            @if (imported(); as r) {
              <div class="rounded-lg bg-emerald-50 p-3 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{{ r.added }} added, {{ r.skipped.length }} skipped.</div>
              @for (s of r.skipped; track s.row) { <div class="text-sm text-slate-500">Row {{ s.row }}{{ s.name ? ' (' + s.name + ')' : '' }}: {{ s.reason }}</div> }
            }
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="importing.set(false); imported.set(null)">Close</button><button class="btn" [disabled]="busy() || !rows().length || !!imported()" (click)="runImport()">Import</button></div>
        </div>
      </div>
    }
    @if (view === 'leads') {
      @if (adding()) {
        <form class="card mb-4 grid gap-2 sm:grid-cols-3" (ngSubmit)="addLead()">
          @if (twins().length) {
            <div class="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 sm:col-span-3 dark:bg-amber-950 dark:text-amber-200">
              <b>This looks like someone you already have:</b>
              @for (d of twins(); track $index) { <div>{{ d.name }} <span class="text-xs">({{ d.mine === false ? 'owned by a colleague, so talk to them first' : d.kind === 'LEAD' ? 'lead' : 'customer' }}{{ d.phone ? ', ' + d.phone : '' }}{{ d.email ? ', ' + d.email : '' }})</span></div> }
            </div>
          }
          <label><span class="label">Name or business</span><input class="input" name="lname" [(ngModel)]="lead.name" required maxlength="150" (blur)="checkTwins()" /></label>
          <label><span class="label">Contact person</span><input class="input" name="contact" [(ngModel)]="lead.contact" /></label>
          <label><span class="label">Phone</span><input class="input" name="phone" [(ngModel)]="lead.phone" (blur)="checkTwins()" /></label>
          <label><span class="label">Email</span><input type="email" class="input" name="lemail" [(ngModel)]="lead.email" (blur)="checkTwins()" /></label>
          <label><span class="label">Where from</span><input class="input" name="source" [(ngModel)]="lead.source" placeholder="Referral, walk-in…" /></label>
          <label class="sm:col-span-3"><span class="label">Notes</span><textarea class="input" rows="2" name="notes" [(ngModel)]="lead.notes" maxlength="1000"></textarea></label>
          <div class="sm:col-span-3 text-right"><button class="btn" [disabled]="busy()">Add lead</button></div>
        </form>
      }
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <input class="input !w-64" type="search" aria-label="Search leads" placeholder="Search name, phone, email…" [ngModel]="search()" (ngModelChange)="searched($event)" />
        <select class="input !w-44" aria-label="Show" [ngModel]="filter()" (ngModelChange)="refilter($event, 'filter')">
          <option value="ALL">All leads</option><option value="HOT">Hot</option><option value="WARM">Warm</option><option value="COLD">Cold</option><option value="CUSTOMER">Now customers</option><option value="LOST">Lost</option></select>
        <select class="input !w-40" aria-label="Order" [ngModel]="sort()" (ngModelChange)="refilter($event, 'sort')"><option value="score">Best first</option><option value="new">Newest first</option><option value="name">By name</option></select>
        <span class="mr-auto text-sm text-slate-500">{{ total() === 0 ? 'No leads' : (pageNo() * size + 1) + '–' + (pageNo() * size + leads().length) + ' of ' + total() }}</span>
        @if (can('CRM.AI.VIEW') && can('CRM.LEAD.CREATE')) { <a class="btn-light" routerLink="/crm/assistant">Add from pasted text (AI)</a> }
        @if (can('CRM.LEAD.CREATE')) { <button class="btn-light" (click)="importing.set(true)">Import from file</button> }
      </div>
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Lead</th><th class="px-3 py-2">Score</th><th class="px-3 py-2">Contact</th><th class="px-3 py-2">Status</th><th class="px-3 py-2">Owner</th><th class="px-3 py-2"></th></tr></thead>
          <tbody>
            @for (l of shown(); track l.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-3 py-2"><button class="text-left font-medium hover:underline" (click)="l.partyId ? open('customer', l.partyId, l.name, l) : open('lead', l.id, l.name, l)">{{ l.name }}</button><div class="text-xs text-slate-500">{{ l.source || 'Source not recorded' }} · added {{ l.createdOn }}</div><div class="max-w-xs text-xs text-slate-400">{{ l.notes }}</div></td>
                <td class="px-3 py-2">@if (l.score !== null) { <span class="badge cursor-help" [class]="grades[l.grade]" [title]="l.scoreReasons.join('\n')">{{ l.grade }} {{ l.score }}</span> } @else { <span class="badge" [class]="grades[l.grade]">{{ l.grade === 'CUSTOMER' ? 'Customer' : 'Lost' }}</span> }</td>
                <td class="px-3 py-2">{{ l.contact }} <div class="text-xs text-slate-500">{{ l.phone }}</div><div class="text-xs text-slate-500">{{ l.email }}</div></td>
                <td class="px-3 py-2">
                  @if (l.status === 'CONVERTED') { <span class="badge badge-green">Customer</span> }
                  @else { <select class="input !w-36 !py-1" aria-label="Status" [ngModel]="l.status" [disabled]="!can('CRM.LEAD.EDIT')" (ngModelChange)="status(l, $event)"><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="QUALIFIED">Qualified</option><option value="LOST">Lost</option></select> }
                </td>
                <td class="px-3 py-2">@if (owners().length && can('CRM.LEAD.EDIT')) { <select class="input !w-36 !py-1" aria-label="Owner" [ngModel]="l.owner" (ngModelChange)="give('leads', l.id, $event)">@for (p of owners(); track p.email) { <option [value]="p.email">{{ p.name }}</option> }</select> } @else { <span class="text-xs text-slate-500">{{ l.owner }}</span> }</td>
                <td class="px-3 py-1.5"><div class="flex flex-wrap justify-end gap-1">
                  @if (l.email && can('CRM.LEAD.EDIT')) { <button class="btn-light !py-1" (click)="writing.set(l); message = { subject: '', text: 'Dear ' + (l.contact || l.name) + ',\n\n' }">Email</button> }
                  @if (can('CRM.ACTIVITY.CREATE')) { <button class="btn-light !py-1" (click)="follow(l)">Follow up</button> }
                  @if (l.status !== 'CONVERTED' && can('CRM.LEAD.EDIT') && can('AR.CUSTOMER.CREATE')) { <button class="btn-light !py-1" (click)="convert(l)">Make customer</button> }
                </div></td>
              </tr>
            } @empty { <tr><td colspan="6" class="px-3 py-10 text-center text-slate-400">{{ search() || filter() !== 'ALL' ? 'No leads match' : 'No leads yet' }}</td></tr> }
          </tbody>
        </table>
      </div>
      @if (total() > size) {
        <div class="mt-3 flex items-center justify-center gap-3">
          <button class="btn-light" [disabled]="pageNo() === 0 || busy()" (click)="go(pageNo() - 1)">Previous</button>
          <span class="text-sm text-slate-500">Page {{ pageNo() + 1 }} of {{ pages() }}</span>
          <button class="btn-light" [disabled]="pageNo() + 1 >= pages() || busy()" (click)="go(pageNo() + 1)">Next</button>
        </div>
      }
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
  readonly grades = GRADES;
  readonly owners = signal<Owner[]>([]);
  readonly approvals = signal<Waiting[]>([]);
  readonly search = signal('');
  readonly filter = signal('ALL');
  readonly sort = signal('score');
  readonly pageNo = signal(0);
  readonly total = signal(0);
  readonly size = 50;
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));
  private typing: ReturnType<typeof setTimeout> | undefined;
  readonly twins = signal<Duplicate[]>([]);
  readonly importing = signal(false);
  readonly rows = signal<Record<string, string | null>[]>([]);
  readonly imported = signal<Imported | null>(null);
  readonly opened = signal<{ kind: Subject; id: number; title: string; email: string | null; phone: string | null } | null>(null);
  readonly shown = computed(() => this.leads());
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
    if (this.can('CRM.LEAD.EDIT') || this.can('CRM.PIPELINE.EDIT')) this.get<Owner[]>('/api/crm/owners').then(o => this.owners.set(o), () => undefined);
  }

  open(kind: Subject, id: number, title: string, lead?: Lead): void {
    this.opened.set({ kind, id, title, email: lead?.email ?? null, phone: lead?.phone ?? null });
  }

  give(what: 'leads' | 'opportunities', id: number, email: string): void {
    this.send('put', `/api/crm/${what}/${id}/owner`, { email }, 'Given');
  }

  async checkTwins(): Promise<void> {
    const q = new URLSearchParams({ name: this.lead.name ?? '', phone: this.lead.phone ?? '', email: this.lead.email ?? '' });
    this.twins.set(await this.get<Duplicate[]>('/api/crm/duplicates?' + q).catch(() => []));
  }

  template(): void {
    downloadCsv('leads-template.csv', [['name', 'contact', 'phone', 'email', 'source', 'notes'], ['Example Hardware', 'Tendai Moyo', '0771234567', 'tendai@example.com', 'Referral', 'Wants 50 bags of cement']]);
  }

  async readFile(event: Event): Promise<void> {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.imported.set(null);
    if (!file) return this.rows.set([]);
    const records = csvRecords(await file.text());
    this.rows.set(records.map(r => ({ name: r('name'), contact: r('contact'), phone: r('phone'), email: r('email'), source: r('source'), notes: r('notes') })));
    if (!this.rows().length) this.toast.error('No rows were found. Check the headings.');
  }

  async runImport(): Promise<void> {
    this.busy.set(true);
    try {
      this.imported.set(await firstValueFrom(this.http.post<Imported>('/api/crm/leads/import', { rows: this.rows() })));
      this.rows.set([]);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** A manager's decision on a discount. Refusing needs a reason, which the salesperson is shown. */
  decide(a: Waiting, approve: boolean): void {
    let note: string | null = '';
    if (!approve) {
      note = prompt('Why is the discount refused? The salesperson will see this.', '');
      if (!note?.trim()) return;
    }
    this.send('post', `/api/crm/opportunities/${a.id}/${approve ? 'approve' : 'reject'}`, { note }, approve ? 'Approved' : 'Refused');
  }

  /** Makes a quotation for the deal's customer from its items (or its value), and remembers it on the deal. */
  async quote(o: Opportunity): Promise<void> {
    const me = this.session.me();
    const currency = me?.companies.find(c => c.id === me.companyId)?.baseCurrency ?? 'USD';
    this.busy.set(true);
    try {
      const items = o.lineCount ? (await firstValueFrom(this.http.get<{ lines: { productId: number | null; description: string; quantity: number; unitPrice: number; discountPercent: number }[] }>(`/api/crm/opportunities/${o.id}/lines`))).lines : [];
      const lines = items.length ? items.map(l => ({ productId: l.productId, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent })) : [{ description: o.title, quantity: 1, unitPrice: o.amount }];
      const made = await firstValueFrom(this.http.post<{ id: number }>('/api/sales/quotations', { partyId: o.partyId, orderDate: this.today, currencyCode: currency, notes: o.title, lines }));
      await firstValueFrom(this.http.put(`/api/crm/opportunities/${o.id}/quotation`, { quotationId: made.id }));
      this.toast.success('Quotation made. Open Quotations to add the items and send it.');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  load(): Promise<void> {
    return this.run(async () => {
      if (this.view === 'leads') {
        const q = new URLSearchParams({ page: String(this.pageNo()), size: String(this.size), sort: this.sort() });
        if (this.search().trim()) q.set('q', this.search().trim());
        if (this.filter() !== 'ALL') q.set('grade', this.filter());
        const page = await this.get<{ items: Lead[]; total: number }>('/api/crm/leads/page?' + q);
        this.leads.set(page.items);
        this.total.set(page.total);
      } else {
        // for the drop-downs: the 200 newest leads
        this.leads.set((await this.get<{ items: Lead[] }>('/api/crm/leads/page?size=200&sort=new')).items);
      }
      if (this.view === 'pipeline') {
        const found = await this.get<{ opportunities: Opportunity[]; customers: { id: number; name: string }[]; stages: string[] }>('/api/crm/opportunities');
        this.opportunities.set(found.opportunities);
        this.customers.set(found.customers);
        this.stages.set(found.stages);
        this.approvals.set(this.can('CRM.PIPELINE.APPROVE') ? await this.get<Waiting[]>('/api/crm/approvals').catch(() => []) : []);
      }
      if (this.view === 'activities') this.activities.set(await this.get<Activity[]>('/api/crm/activities'));
    });
  }

  /** Searching waits for a pause in typing, then asks the server. */
  searched(value: string): void {
    this.search.set(value);
    clearTimeout(this.typing);
    this.typing = setTimeout(() => { this.pageNo.set(0); this.load(); }, 300);
  }

  refilter(value: string, what: 'filter' | 'sort'): void {
    (what === 'filter' ? this.filter : this.sort).set(value);
    this.pageNo.set(0);
    this.load();
  }

  go(page: number): void {
    this.pageNo.set(Math.max(0, page));
    this.load();
  }

  private blankLead() {
    return { name: '', contact: '', phone: '', email: '', source: '', notes: '' };
  }

  private blankDeal() {
    return { title: '', leadId: null as number | null, partyId: null as number | null, stage: 'PROSPECT', amount: null as number | null, probability: 50, expectedClose: null as string | null, nextStep: '' };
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
    let lostReason: string | null = null;
    if (stage === 'LOST') {
      lostReason = prompt('Why was it lost? (this helps you see what to fix)', o.lostReason ?? '');
      if (lostReason === null) return;
    }
    const body = { title: o.title, leadId: o.leadId, partyId: o.partyId, amount: o.amount, probability: o.probability, expectedClose: o.expectedClose, nextStep: o.nextStep, lostReason, stage };
    this.send('put', `/api/crm/opportunities/${o.id}`, body, `Moved to ${NAMES[stage]}`);
  }

  drop(stage: string): void {
    if (this.dragging) this.moveTo(this.dragging, stage);
    this.dragging = null;
  }

  async addLead(): Promise<void> {
    if (await this.send('post', '/api/crm/leads', { ...this.lead, email: this.lead.email || null })) {
      this.lead = this.blankLead();
      this.twins.set([]);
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
