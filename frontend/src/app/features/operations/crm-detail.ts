import { DecimalPipe } from '@angular/common';
import { Component, effect, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Screen } from './base';

export type Subject = 'lead' | 'deal' | 'customer';
interface Entry { at: string; type: string; title: string; detail: string | null; who: string | null }
interface Action { kind: string; subject: string; inDays: number }
interface Brief { summary: string; mood: string; risks: string[]; nextActions: Action[] }
interface Item { productId: number | null; description: string; quantity: number; unitPrice: number; discountPercent: number }
interface Items { lines: Item[]; amount: number; discountPercent: number; approvalStatus: string | null; approvalBy: string | null; approvalNote: string | null; maxDiscount: number | null }
interface Account { customer: { name: string; phone: string | null; email: string | null; contactName: string | null; city: string | null }; account: { invoices: number; invoiced: number; owed: number; lastInvoice: string | null }; deals: { openDeals: number; openValue: number } }

const BADGE: Record<string, string> = { NOTE: 'badge', TODO: 'badge-amber', DONE: 'badge-green', STAGE: 'badge', CREATED: 'badge' };
const LABEL: Record<string, string> = { NOTE: 'Note', TODO: 'To do', DONE: 'Done', STAGE: 'Deal', CREATED: 'Added' };
const GOALS: [string, string][] = [['FOLLOW_UP', 'Follow up'], ['PROPOSAL', 'Send a proposal'], ['REMINDER', 'Remind them'], ['THANK_YOU', 'Say thank you'], ['REENGAGE', 'Win back interest'], ['PAYMENT_REMINDER', 'Payment reminder']];

/** Everything about one lead, deal or customer in one place: what has happened, a note box, and the AI brief and message writer. */
@Component({
  selector: 'app-crm-detail',
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="modal-backdrop">
      <div class="modal max-w-3xl" role="dialog" aria-modal="true" [attr.aria-label]="title()">
        <div class="modal-head">
          <div class="mr-auto"><h2 class="text-xl font-bold">{{ title() }}</h2><p class="text-sm text-slate-500">{{ kind() === 'lead' ? 'Lead' : kind() === 'deal' ? 'Deal' : 'Customer' }}</p></div>
          <button type="button" class="modal-close" aria-label="Close" (click)="closed.emit()">×</button>
        </div>
        <div class="flex gap-1 border-b border-slate-200 px-6 dark:border-slate-800">
          <button class="border-b-2 px-3 py-2 font-medium" [class]="tab() === 'history' ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-transparent text-slate-500'" (click)="tab.set('history')">History</button>
          @if (kind() === 'deal') {
            <button class="border-b-2 px-3 py-2 font-medium" [class]="tab() === 'items' ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-transparent text-slate-500'" (click)="tab.set('items')">Items and discount</button>
          }
          @if (can('CRM.AI.VIEW') && ai()) {
            <button class="border-b-2 px-3 py-2 font-medium" [class]="tab() === 'ai' ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-transparent text-slate-500'" (click)="tab.set('ai')">AI assistant</button>
          }
        </div>
        <div class="space-y-4 overflow-y-auto px-6 py-5">
          @if (tab() === 'history') {
            @if (account(); as a) {
              <div class="grid gap-3 sm:grid-cols-4">
                <div class="card !p-3"><div class="text-xs text-slate-500">Invoices</div><div class="text-lg font-bold">{{ a.account.invoices }}</div></div>
                <div class="card !p-3"><div class="text-xs text-slate-500">Invoiced</div><div class="text-lg font-bold">{{ a.account.invoiced | number: '1.2-2' }}</div></div>
                <div class="card !p-3"><div class="text-xs text-slate-500">Owes you</div><div class="text-lg font-bold" [class.text-red-600]="a.account.owed > 0">{{ a.account.owed | number: '1.2-2' }}</div></div>
                <div class="card !p-3"><div class="text-xs text-slate-500">Open deals</div><div class="text-lg font-bold">{{ a.deals.openDeals }} · {{ a.deals.openValue | number: '1.0-0' }}</div></div>
              </div>
            }
            @if (can('CRM.LEAD.EDIT') || can('CRM.PIPELINE.EDIT') || can('CRM.ACTIVITY.CREATE')) {
              <form class="flex gap-2" (ngSubmit)="addNote()">
                <input class="input" name="note" [(ngModel)]="note" placeholder="Write a note: what was said, what was agreed…" maxlength="2000" required />
                <button class="btn whitespace-nowrap" [disabled]="busy() || !note.trim()">Add note</button>
              </form>
            }
            <ol class="space-y-2">
              @for (e of timeline(); track $index) {
                <li class="flex gap-3 border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800">
                  <span class="badge mt-0.5 h-fit w-14 text-center" [class]="badge(e.type)">{{ label(e.type) }}</span>
                  <div class="min-w-0 flex-1"><div class="font-medium">{{ e.title }}</div>@if (e.detail) { <div class="text-sm whitespace-pre-line text-slate-500">{{ e.detail }}</div> }
                    <div class="text-xs text-slate-400">{{ e.at.slice(0, 16) }} @if (e.who) { · {{ e.who }} }</div></div>
                </li>
              } @empty { <li class="py-6 text-center text-slate-400">Nothing yet. Add the first note.</li> }
            </ol>
          } @else if (tab() === 'items') {
            @if (items(); as it) {
              @if (it.approvalStatus === 'PENDING') { <div class="rounded-lg bg-amber-50 p-3 text-amber-800 dark:bg-amber-950 dark:text-amber-200">The discount of {{ it.discountPercent }}% is above the company's limit of {{ it.maxDiscount }}%. A manager has to approve it before this deal is quoted or won.</div> }
              @if (it.approvalStatus === 'REJECTED') { <div class="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">The discount was refused by {{ it.approvalBy }}: {{ it.approvalNote }}. Change the items to ask again.</div> }
              @if (it.approvalStatus === 'APPROVED') { <div class="rounded-lg bg-emerald-50 p-3 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">The discount was approved by {{ it.approvalBy }}{{ it.approvalNote ? ': ' + it.approvalNote : '' }}.</div> }
              @if (it.maxDiscount !== null && !it.approvalStatus) { <p class="text-sm text-slate-500">Discounts above {{ it.maxDiscount }}% need a manager's approval.</p> }
              <div class="relative"><input class="input" name="find" [(ngModel)]="find" (ngModelChange)="search()" placeholder="Find a product to add…" autocomplete="off" />
                @if (found().length) {
                  <div class="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    @for (p of found(); track p.id) { <button type="button" class="flex w-full justify-between px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800" (click)="add(p)"><span>{{ p.name }} <span class="text-xs text-slate-400">{{ p.code }}</span></span><span>{{ p.price | number: '1.2-2' }}</span></button> }
                  </div>
                }</div>
              <table class="w-full text-left text-sm">
                <thead class="text-xs text-slate-500 uppercase"><tr><th class="py-1">Item</th><th class="py-1">Qty</th><th class="py-1">Price</th><th class="py-1">Discount %</th><th class="py-1 text-right">Total</th><th></th></tr></thead>
                <tbody>
                  @for (l of itemRows; track $index) {
                    <tr class="border-t border-slate-100 dark:border-slate-800">
                      <td class="py-1 pr-2"><input class="input !py-1" [name]="'d' + $index" [(ngModel)]="l.description" maxlength="250" /></td>
                      <td class="w-20 pr-2"><input type="number" min="0" step="any" class="input !py-1" [name]="'q' + $index" [(ngModel)]="l.quantity" /></td>
                      <td class="w-28 pr-2"><input type="number" min="0" step="any" class="input !py-1" [name]="'p' + $index" [(ngModel)]="l.unitPrice" /></td>
                      <td class="w-24 pr-2"><input type="number" min="0" max="100" step="any" class="input !py-1" [name]="'x' + $index" [(ngModel)]="l.discountPercent" /></td>
                      <td class="w-28 text-right">{{ total(l) | number: '1.2-2' }}</td>
                      <td class="w-8 text-right"><button type="button" class="text-slate-400 hover:text-red-600" aria-label="Remove" (click)="itemRows.splice($index, 1)">×</button></td>
                    </tr>
                  } @empty { <tr><td colspan="6" class="py-6 text-center text-slate-400">No items. The deal's value is a single figure. Add items to build it from products and prices.</td></tr> }
                </tbody>
              </table>
              <div class="flex flex-wrap items-center gap-3">
                <button type="button" class="btn-light" (click)="itemRows.push({ productId: null, description: '', quantity: 1, unitPrice: 0, discountPercent: 0 })">Add a line</button>
                <span class="mr-auto text-sm text-slate-500">Biggest discount {{ biggest() }}%</span>
                <span class="text-lg font-bold">{{ sum() | number: '1.2-2' }}</span>
                @if (can('CRM.PIPELINE.EDIT')) { <button class="btn" [disabled]="busy()" (click)="saveItems()">Save the items</button> }
              </div>
              @if (it.approvalStatus === 'PENDING' && can('CRM.PIPELINE.APPROVE')) {
                <div class="flex gap-2 border-t border-slate-200 pt-3 dark:border-slate-800"><span class="mr-auto self-center text-sm">You can decide this discount.</span>
                  <button class="btn" [disabled]="busy()" (click)="decide(true)">Approve</button><button class="btn-light" [disabled]="busy()" (click)="decide(false)">Refuse</button></div>
              }
            }
          } @else {
            <section class="space-y-3">
              <div class="flex items-center gap-2"><h3 class="mr-auto font-bold">Where things stand</h3>
                <button class="btn-light" [disabled]="busy()" (click)="makeBrief()">{{ brief() ? 'Ask again' : 'Brief me' }}</button></div>
              @if (brief(); as b) {
                <div class="card space-y-2">
                  <p>{{ b.summary }}</p>
                  <span class="badge" [class]="b.mood === 'POSITIVE' ? 'badge-green' : b.mood === 'AT_RISK' ? 'badge-red' : ''">{{ b.mood === 'POSITIVE' ? 'Looking good' : b.mood === 'AT_RISK' ? 'At risk' : 'Steady' }}</span>
                  @if (b.risks.length) { <ul class="list-disc pl-5 text-sm text-slate-600 dark:text-slate-300">@for (r of b.risks; track r) { <li>{{ r }}</li> }</ul> }
                  @if (b.nextActions.length) {
                    <div class="pt-1 text-sm font-semibold">Suggested next steps</div>
                    @for (a of b.nextActions; track a.subject; let i = $index) {
                      <div class="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                        <span class="badge">{{ a.kind }}</span><span class="mr-auto">{{ a.subject }} <span class="text-xs text-slate-400">{{ a.inDays === 0 ? 'today' : 'in ' + a.inDays + ' days' }}</span></span>
                        @if (can('CRM.ACTIVITY.CREATE')) { <button class="btn-light !py-1" [disabled]="added().has(i) || busy()" (click)="follow(a, i)">{{ added().has(i) ? 'Added' : 'Add to follow-ups' }}</button> }
                      </div>
                    }
                  }
                </div>
                <p class="text-xs text-slate-400">The AI only suggests. Check it before you rely on it.</p>
              }
            </section>
            <section class="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <h3 class="font-bold">Write a message</h3>
              <div class="grid gap-2 sm:grid-cols-3">
                <label><span class="label">Through</span><select class="input" name="channel" [(ngModel)]="channel"><option value="EMAIL">Email</option><option value="SMS">Text message</option><option value="WHATSAPP">WhatsApp</option></select></label>
                <label class="sm:col-span-2"><span class="label">Purpose</span><select class="input" name="goal" [(ngModel)]="goal">@for (g of goals; track g[0]) { <option [value]="g[0]">{{ g[1] }}</option> }</select></label>
                <label class="sm:col-span-3"><span class="label">Anything it should mention (optional)</span><input class="input" name="instructions" [(ngModel)]="instructions" maxlength="500" placeholder="For example: offer delivery on Friday" /></label>
              </div>
              <button class="btn-light" [disabled]="busy()" (click)="makeDraft()">Write it</button>
              @if (draft(); as d) {
                <div class="space-y-2">
                  @if (d.subject) { <label class="block"><span class="label">Subject</span><input class="input" name="dsubject" [(ngModel)]="d.subject" /></label> }
                  <label class="block"><span class="label">Message (edit it as you like)</span><textarea class="input" rows="8" name="dbody" [(ngModel)]="d.body"></textarea></label>
                  <div class="flex flex-wrap gap-2">
                    <button class="btn-light" (click)="copy(d)">Copy</button>
                    @if (channel === 'EMAIL' && kind() === 'lead' && email() && can('CRM.LEAD.EDIT')) { <button class="btn" [disabled]="busy()" (click)="sendEmail(d)">Send email to {{ email() }}</button> }
                    @if (channel === 'WHATSAPP' && whatsapp(d); as link) { <a class="btn-light" [href]="link" target="_blank" rel="noopener">Open in WhatsApp</a> }
                  </div>
                </div>
              }
            </section>
          }
        </div>
      </div>
    </div>
  `,
})
export class CrmDetail extends Screen implements OnInit {
  readonly kind = input.required<Subject>();
  readonly id = input.required<number>();
  readonly title = input.required<string>();
  readonly email = input<string | null>(null);
  readonly phone = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  readonly goals = GOALS;
  readonly tab = signal<'history' | 'items' | 'ai'>('history');
  readonly items = signal<Items | null>(null);
  readonly found = signal<{ id: number; code: string; name: string; price: number }[]>([]);
  itemRows: Item[] = [];
  find = '';
  private typing: ReturnType<typeof setTimeout> | undefined;
  readonly timeline = signal<Entry[]>([]);
  readonly account = signal<Account | null>(null);
  readonly ai = signal(false);
  readonly brief = signal<Brief | null>(null);
  readonly draft = signal<{ subject: string; body: string } | null>(null);
  readonly added = signal(new Set<number>());
  note = '';
  channel = 'EMAIL';
  goal = 'FOLLOW_UP';
  instructions = '';

  constructor() {
    super();
    effect(() => { this.kind(); this.id(); this.brief.set(null); this.draft.set(null); this.added.set(new Set()); });
  }

  ngOnInit(): void {
    this.load();
    if (this.can('CRM.AI.VIEW')) this.get<{ available: boolean }>('/api/crm/ai').then(s => this.ai.set(s.available), () => this.ai.set(false));
  }

  load(): Promise<void> {
    return this.run(async () => {
      this.timeline.set(await this.get<Entry[]>(`/api/crm/timeline/${this.kind()}/${this.id()}`));
      if (this.kind() === 'customer') this.account.set(await this.get<Account>(`/api/crm/customers/${this.id()}/overview`));
      if (this.kind() === 'deal') {
        const it = await this.get<Items>(`/api/crm/opportunities/${this.id()}/lines`);
        this.items.set(it);
        this.itemRows = it.lines.map(l => ({ ...l }));
      }
    });
  }

  total(l: Item): number { return (l.quantity || 0) * (l.unitPrice || 0) * (1 - (l.discountPercent || 0) / 100); }
  sum(): number { return this.itemRows.reduce((t, l) => t + this.total(l), 0); }
  biggest(): number { return this.itemRows.reduce((m, l) => Math.max(m, l.discountPercent || 0), 0); }

  search(): void {
    clearTimeout(this.typing);
    if (this.find.trim().length < 2) return this.found.set([]);
    this.typing = setTimeout(async () => this.found.set(await this.get<{ id: number; code: string; name: string; price: number }[]>('/api/crm/product-search?q=' + encodeURIComponent(this.find.trim())).catch(() => [])), 250);
  }

  add(p: { id: number; name: string; price: number }): void {
    this.itemRows.push({ productId: p.id, description: p.name, quantity: 1, unitPrice: Number(p.price) || 0, discountPercent: 0 });
    this.find = '';
    this.found.set([]);
  }

  async saveItems(): Promise<void> {
    const lines = this.itemRows.filter(l => l.description.trim()).map(l => ({ productId: l.productId, description: l.description.trim(), quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), discountPercent: Number(l.discountPercent) || 0 }));
    if (await this.send('put', `/api/crm/opportunities/${this.id()}/lines`, { lines }, 'Items saved')) this.changed.emit();
  }

  async decide(approve: boolean): Promise<void> {
    let note: string | null = '';
    if (!approve) {
      note = prompt('Why is the discount refused? The salesperson will see this.', '');
      if (!note?.trim()) return;
    }
    if (await this.send('post', `/api/crm/opportunities/${this.id()}/${approve ? 'approve' : 'reject'}`, { note }, approve ? 'Approved' : 'Refused')) this.changed.emit();
  }

  badge(type: string): string { return BADGE[type] ?? 'badge'; }
  label(type: string): string { return LABEL[type] ?? type; }

  private subject(): Record<string, number> {
    return this.kind() === 'lead' ? { leadId: this.id() } : this.kind() === 'deal' ? { opportunityId: this.id() } : { partyId: this.id() };
  }

  async addNote(): Promise<void> {
    if (await this.send('post', '/api/crm/notes', { ...this.subject(), body: this.note.trim() }, 'Note added')) {
      this.note = '';
      this.changed.emit();
    }
  }

  private async ask<T>(url: string, body: unknown): Promise<T | null> {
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

  async makeBrief(): Promise<void> {
    const b = await this.ask<Brief>('/api/crm/ai/brief', { kind: this.kind(), id: this.id() });
    if (b) { this.brief.set(b); this.added.set(new Set()); }
  }

  async follow(a: Action, index: number): Promise<void> {
    const due = new Date(Date.now() + a.inDays * 86400000).toISOString().slice(0, 10);
    const ok = await this.send('post', '/api/crm/activities', { kind: a.kind, subject: a.subject, dueDate: due, ...this.subject() }, 'Added to follow-ups');
    if (ok) this.added.update(s => new Set(s).add(index));
  }

  async makeDraft(): Promise<void> {
    const d = await this.ask<{ subject: string; body: string }>('/api/crm/ai/draft', { kind: this.kind(), id: this.id(), channel: this.channel, goal: this.goal, instructions: this.instructions || null });
    if (d) this.draft.set(d);
  }

  async copy(d: { subject: string; body: string }): Promise<void> {
    await navigator.clipboard.writeText((d.subject ? d.subject + '\n\n' : '') + d.body);
    this.toast.success('Copied');
  }

  async sendEmail(d: { subject: string; body: string }): Promise<void> {
    if (!confirm(`Send this email to ${this.email()}?`)) return;
    if (await this.send('post', `/api/crm/leads/${this.id()}/email`, { subject: d.subject || this.title(), text: d.body }, 'Sent')) this.changed.emit();
  }

  /** A WhatsApp link with the message filled in. Zimbabwean numbers starting with 0 become +263. */
  whatsapp(d: { body: string }): string | null {
    let digits = (this.phone() ?? '').replace(/[^0-9]/g, '');
    if (!digits) return null;
    if (digits.startsWith('0')) digits = '263' + digits.slice(1);
    return `https://wa.me/${digits}?text=${encodeURIComponent(d.body)}`;
  }
}
