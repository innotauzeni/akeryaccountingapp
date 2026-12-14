import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Screen } from './base';

interface Pulled { name: string; contact: string; phone: string; email: string; source: string; notes: string }
interface Duplicate { kind: string; id: number | null; name: string; phone: string | null; email: string | null; mine?: boolean }
interface FollowUp { kind: string; subject: string; inDays: number; keep?: boolean }
interface Minutes { summary: string; nextStep: string; stage: string; followUps: FollowUp[] }
interface Pick { id: number; name: string }
interface Deal { id: number; title: string; leadId: number | null; partyId: number | null; stage: string; amount: number; probability: number; expectedClose: string | null; nextStep: string | null; who: string }

const STAGE_NAMES: Record<string, string> = { PROSPECT: 'Prospect', PROPOSAL: 'Proposal', NEGOTIATION: 'Negotiation', WON: 'Won', LOST: 'Lost' };

/** The AI helpers for sales: read pasted text into a lead, and read meeting notes into a summary and follow-ups. The AI only suggests; you decide. */
@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">AI assistant</h1><p class="text-slate-500">Save typing: paste text or notes and check what comes back</p></div></div>

    @if (!available()) {
      <div class="card">The AI assistant has not been switched on for this system. Ask the system owner to add the AI key.</div>
    } @else {
      <div class="grid gap-4 lg:grid-cols-2">
        <section class="card space-y-3">
          <h2 class="text-lg font-bold">Add a lead from pasted text</h2>
          <p class="text-sm text-slate-500">Paste a WhatsApp message, an email, a business card typed out, or a list of details. The AI picks out the name, phone and email for you to check.</p>
          <textarea class="input" rows="6" name="paste" aria-label="Pasted text" [(ngModel)]="paste" maxlength="6000" placeholder="Hi, this is Rudo from Moyo Bakery. Please quote me for 200 kg of flour. My number is 0715550101"></textarea>
          <button class="btn-light" [disabled]="busy() || !paste.trim()" (click)="pull()">{{ busy() ? 'Reading…' : 'Read it' }}</button>
          @if (pulled(); as p) {
            @if (twins().length) {
              <div class="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200"><b>You may already have them:</b>
                @for (d of twins(); track $index) { <div>{{ d.name }} ({{ d.mine === false ? 'owned by a colleague' : d.kind === 'LEAD' ? 'lead' : 'customer' }}{{ d.phone ? ', ' + d.phone : '' }})</div> }</div>
            }
            <form class="grid gap-2 sm:grid-cols-2" (ngSubmit)="addLead()">
              <label><span class="label">Name or business</span><input class="input" name="n" [(ngModel)]="p.name" required maxlength="150" /></label>
              <label><span class="label">Contact person</span><input class="input" name="c" [(ngModel)]="p.contact" maxlength="150" /></label>
              <label><span class="label">Phone</span><input class="input" name="p" [(ngModel)]="p.phone" maxlength="60" /></label>
              <label><span class="label">Email</span><input type="email" class="input" name="e" [(ngModel)]="p.email" maxlength="190" /></label>
              <label><span class="label">Where from</span><input class="input" name="s" [(ngModel)]="p.source" maxlength="60" /></label>
              <label class="sm:col-span-2"><span class="label">Notes</span><textarea class="input" rows="2" name="o" [(ngModel)]="p.notes" maxlength="1000"></textarea></label>
              <div class="text-right sm:col-span-2"><button class="btn" [disabled]="busy() || !can('CRM.LEAD.CREATE')">Add this lead</button></div>
            </form>
          }
        </section>

        <section class="card space-y-3">
          <h2 class="text-lg font-bold">Meeting notes to follow-ups</h2>
          <p class="text-sm text-slate-500">Type or paste what was said. You get a short summary and the follow-ups it needs; tick the ones to keep.</p>
          <div class="grid gap-2 sm:grid-cols-3">
            <label><span class="label">About a</span><select class="input" name="kind" [ngModel]="kind" (ngModelChange)="chooseKind($event)"><option value="lead">Lead</option><option value="deal">Deal</option><option value="customer">Customer</option></select></label>
            <label class="sm:col-span-2"><span class="label">Which one</span><select class="input" name="which" [(ngModel)]="which"><option [ngValue]="null">Choose…</option>@for (p of choices(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
          </div>
          <textarea class="input" rows="6" name="notes" aria-label="Meeting notes" [(ngModel)]="notes" maxlength="8000" placeholder="Met Mr Dube at the shop. He will try 50 bags next week. Wants delivery on Friday. Send him the quote by Wednesday."></textarea>
          <button class="btn-light" [disabled]="busy() || !which || !notes.trim()" (click)="readNotes()">{{ busy() ? 'Reading…' : 'Read the notes' }}</button>
          @if (minutes(); as m) {
            <div class="space-y-2">
              <label class="block"><span class="label">Summary (saved as a note)</span><textarea class="input" rows="3" name="sum" [(ngModel)]="m.summary" maxlength="2000"></textarea></label>
              @for (f of m.followUps; track $index) {
                <div class="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                  <input type="checkbox" [name]="'k' + $index" [(ngModel)]="f.keep" aria-label="Keep this follow-up" />
                  <span class="badge">{{ f.kind }}</span><input class="input !py-1" [name]="'f' + $index" [(ngModel)]="f.subject" maxlength="200" />
                  <span class="text-xs whitespace-nowrap text-slate-400">{{ f.inDays === 0 ? 'today' : 'in ' + f.inDays + ' days' }}</span>
                </div>
              } @empty { <p class="text-sm text-slate-400">No follow-ups were found in the notes.</p> }
              @if (kind === 'deal' && deal(); as d) {
                @if (m.nextStep) { <label class="flex items-center gap-2"><input type="checkbox" name="applyNext" [(ngModel)]="applyNext" /> Set the deal's next step to: <i>{{ m.nextStep }}</i></label> }
                @if (m.stage && m.stage !== d.stage) { <label class="flex items-center gap-2"><input type="checkbox" name="applyStage" [(ngModel)]="applyStage" /> Move the deal from {{ stageNames[d.stage] }} to {{ stageNames[m.stage] }}</label> }
              }
              <div class="text-right"><button class="btn" [disabled]="busy()" (click)="save()">Save these</button></div>
            </div>
          }
        </section>
      </div>
      <p class="mt-4 text-sm text-slate-500">For a read of the whole pipeline, open the <a class="text-[var(--primary)] underline" routerLink="/crm/overview">Overview</a> and choose "Ask AI to read this". For a brief on one lead, deal or customer, or a message written for them, open it from the list.</p>
    }
  `,
})
export class CrmAssistant extends Screen implements OnInit {
  readonly stageNames = STAGE_NAMES;
  readonly available = signal(true);
  readonly pulled = signal<Pulled | null>(null);
  readonly twins = signal<Duplicate[]>([]);
  readonly minutes = signal<Minutes | null>(null);
  readonly choices = signal<Pick[]>([]);
  private leads: Pick[] = [];
  private deals: Deal[] = [];
  private customers: Pick[] = [];
  paste = '';
  notes = '';
  kind: 'lead' | 'deal' | 'customer' = 'lead';
  which: number | null = null;
  applyNext = true;
  applyStage = false;

  ngOnInit(): void {
    this.get<{ available: boolean }>('/api/crm/ai').then(s => this.available.set(s.available), () => this.available.set(false));
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      if (this.can('CRM.LEAD.VIEW')) this.leads = (await this.get<{ items: (Pick & { status?: string })[] }>('/api/crm/leads/page?size=200&sort=new')).items.filter(l => l.status !== 'CONVERTED');
      if (this.can('CRM.PIPELINE.VIEW')) {
        const found = await this.get<{ opportunities: Deal[]; customers: Pick[] }>('/api/crm/opportunities');
        this.deals = found.opportunities.filter(o => o.stage !== 'WON' && o.stage !== 'LOST');
        this.customers = found.customers;
      }
      this.chooseKind(this.kind);
    });
  }

  chooseKind(kind: 'lead' | 'deal' | 'customer'): void {
    this.kind = kind;
    this.which = null;
    this.minutes.set(null);
    this.choices.set(kind === 'lead' ? this.leads : kind === 'deal' ? this.deals.map(d => ({ id: d.id, name: `${d.title} (${d.who})` })) : this.customers);
  }

  deal(): Deal | undefined {
    return this.deals.find(d => d.id === this.which);
  }

  private async post<T>(url: string, body: unknown): Promise<T | null> {
    this.busy.set(true);
    try {
      return await firstValueFrom(this.http.post<T>(url, body));
    } catch (e) {
      this.toast.error(message(e));
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  async pull(): Promise<void> {
    const p = await this.post<Pulled>('/api/crm/ai/extract', { text: this.paste });
    if (!p) return;
    this.pulled.set(p);
    const q = new URLSearchParams({ name: p.name, phone: p.phone, email: p.email });
    this.twins.set(await this.get<Duplicate[]>('/api/crm/duplicates?' + q).catch(() => []));
  }

  async addLead(): Promise<void> {
    const p = this.pulled()!;
    if (await this.send('post', '/api/crm/leads', { ...p, email: p.email || null }, 'Lead added')) {
      this.pulled.set(null);
      this.paste = '';
      this.twins.set([]);
    }
  }

  async readNotes(): Promise<void> {
    const m = await this.post<Minutes>('/api/crm/ai/meeting', { kind: this.kind, id: this.which, text: this.notes });
    if (!m) return;
    m.followUps.forEach(f => (f.keep = true));
    this.applyNext = true;
    this.applyStage = false;
    this.minutes.set(m);
  }

  async save(): Promise<void> {
    const m = this.minutes()!;
    const subject = this.kind === 'lead' ? { leadId: this.which } : this.kind === 'deal' ? { opportunityId: this.which } : { partyId: this.which };
    this.busy.set(true);
    try {
      if (m.summary.trim()) await firstValueFrom(this.http.post('/api/crm/notes', { ...subject, body: m.summary.trim() }));
      for (const f of m.followUps.filter(x => x.keep && x.subject.trim())) {
        const due = new Date(Date.now() + f.inDays * 86400000).toISOString().slice(0, 10);
        await firstValueFrom(this.http.post('/api/crm/activities', { kind: f.kind, subject: f.subject.trim(), dueDate: due, ...subject }));
      }
      const d = this.deal();
      if (this.kind === 'deal' && d && ((this.applyNext && m.nextStep) || (this.applyStage && m.stage))) {
        const stage = this.applyStage && m.stage ? m.stage : d.stage;
        if (stage === 'LOST') this.toast.error('The deal was not moved to Lost. Do that from the pipeline so you can give a reason.');
        else await firstValueFrom(this.http.put(`/api/crm/opportunities/${d.id}`, {
          title: d.title, leadId: d.leadId, partyId: d.partyId, amount: d.amount, probability: d.probability, expectedClose: d.expectedClose,
          stage, nextStep: this.applyNext && m.nextStep ? m.nextStep : d.nextStep,
        }));
      }
      this.toast.success('Saved');
      this.minutes.set(null);
      this.notes = '';
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
