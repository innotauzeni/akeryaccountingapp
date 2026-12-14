import { DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Screen } from './base';

interface Person { email: string; name: string }
interface Team { id: number; name: string; members: { email: string; name: string | null; isLead: boolean | number }[] }
interface Row extends Person { target: number; won: number; draft?: number }
interface Settings { digestEnabled: boolean; aiEnabled: boolean; aiPerHour: number | null; maxDiscount: number | null }
interface Form { id: number; name: string; source: string; teamId: number | null; teamName: string | null; owner: string | null; thankYouUrl: string | null; active: boolean | number; leads: number; lastUsedAt: string | null; tokenPrefix: string }
interface Inbound { configured: boolean; received?: number; filed?: number; lastUsedAt?: string; tokenPrefix?: string }
interface Targets { month: string; people: Row[]; sumTarget: number; sumWon: number; companyTarget: number | null; canEdit: boolean }

/** Sales teams and who leads them, the monthly targets, and the daily email: the set-up a bigger sales team needs. */
@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Teams and targets</h1><p class="text-slate-500">Who leads whom, what each person is aiming for, and the morning email</p></div></div>

    <section class="card mb-4 space-y-3">
      <div class="flex items-center gap-2"><h2 class="mr-auto text-lg font-bold">Teams</h2>
        @if (can('CRM.TEAM.EDIT')) { <form class="flex gap-2" (ngSubmit)="addTeam()"><input class="input !w-48" name="team" [(ngModel)]="teamName" placeholder="New team name" maxlength="80" required /><button class="btn" [disabled]="busy() || !teamName.trim()">Add team</button></form> }</div>
      <p class="text-sm text-slate-500">A team leader can see the leads, deals and follow-ups of the people in the team, if their role has <b>See my team's</b> (Roles → CRM → Pipeline). Without it, everyone sees only their own work, and with <b>See everyone's</b> they see the whole company.</p>
      @for (t of teams(); track t.id) {
        <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div class="flex flex-wrap items-center gap-2"><span class="mr-auto font-semibold">{{ t.name }}</span>
            @if (can('CRM.TEAM.EDIT')) {
              <button class="btn-light !py-1" (click)="edit(t)">{{ editing() === t.id ? 'Close' : 'Choose people' }}</button>
              <button class="btn-light !py-1" (click)="removeTeam(t)">Delete</button>
            }</div>
          <div class="mt-2 flex flex-wrap gap-1.5">
            @for (m of t.members; track m.email) { <span class="badge" [class]="m.isLead ? 'badge-green' : ''">{{ m.name || m.email }}{{ m.isLead ? ' · leader' : '' }}</span> } @empty { <span class="text-sm text-slate-400">Nobody yet</span> }
          </div>
          @if (editing() === t.id) {
            <div class="mt-3 space-y-1 border-t border-slate-100 pt-3 dark:border-slate-800">
              @for (p of people(); track p.email) {
                <div class="flex items-center gap-3"><label class="flex w-72 items-center gap-2"><input type="checkbox" [name]="'in' + p.email" [(ngModel)]="picks[p.email].on" /> {{ p.name }} <span class="text-xs text-slate-400">{{ p.email }}</span></label>
                  <label class="flex items-center gap-1 text-sm"><input type="checkbox" [name]="'lead' + p.email" [(ngModel)]="picks[p.email].lead" [disabled]="!picks[p.email].on" /> leader</label></div>
              }
              <div class="pt-2 text-right"><button class="btn" [disabled]="busy()" (click)="saveMembers(t)">Save the team</button></div>
            </div>
          }
        </div>
      } @empty { <p class="py-4 text-center text-slate-400">No teams yet</p> }
    </section>

    <section class="card mb-4 space-y-3">
      <div class="flex flex-wrap items-center gap-2"><h2 class="mr-auto text-lg font-bold">Monthly targets</h2>
        <label class="flex items-center gap-2"><span class="label !mb-0">Month</span><input type="month" class="input !w-44" name="month" [ngModel]="month()" (ngModelChange)="pickMonth($event)" /></label></div>
      @if (targets(); as t) {
        <p class="text-sm text-slate-500">Won means deals moved to Won in that month. @if (t.canEdit) { Type a target and press <b>Save targets</b>. }</p>
        <table class="w-full text-left text-sm">
          <thead class="text-xs text-slate-500 uppercase"><tr><th class="py-1">Person</th><th class="py-1 text-right">Target</th><th class="py-1 text-right">Won</th><th class="w-48 py-1 pl-4">Progress</th></tr></thead>
          <tbody>
            @if (t.companyTarget !== null || (t.canEdit && all())) {
              <tr class="border-t border-slate-100 font-medium dark:border-slate-800"><td class="py-2">Whole company</td>
                <td class="py-2 text-right">@if (t.canEdit && all()) { <input type="number" min="0" class="input !w-32 !py-1 text-right" name="company" [(ngModel)]="companyDraft" /> } @else { {{ t.companyTarget | number: '1.0-0' }} }</td>
                <td class="py-2 text-right">{{ t.sumWon | number: '1.0-0' }}</td><td class="py-2 pl-4"><div class="h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded bg-[var(--primary)]" [style.width.%]="pct(t.sumWon, companyDraft ?? t.companyTarget ?? t.sumTarget)"></div></div></td></tr>
            }
            @for (r of t.people; track r.email) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-2">{{ r.name }}</td>
                <td class="py-2 text-right">@if (t.canEdit) { <input type="number" min="0" class="input !w-32 !py-1 text-right" [name]="'t' + r.email" [(ngModel)]="r.draft" /> } @else { {{ r.target | number: '1.0-0' }} }</td>
                <td class="py-2 text-right">{{ r.won | number: '1.0-0' }}</td>
                <td class="py-2 pl-4"><div class="h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded" [class]="pct(r.won, r.draft ?? r.target) >= 100 ? 'bg-emerald-500' : 'bg-[var(--primary)]'" [style.width.%]="pct(r.won, r.draft ?? r.target)"></div></div>
                  <div class="text-xs text-slate-400">{{ (r.draft ?? r.target) > 0 ? pct(r.won, r.draft ?? r.target) + '% of target' : 'no target' }}</div></td></tr>
            }
          </tbody>
        </table>
        @if (t.canEdit) {
          <div class="flex flex-wrap items-center gap-3"><label class="flex items-center gap-2 text-sm"><input type="checkbox" name="repeat" [(ngModel)]="repeat" /> Use the same targets for the next 12 months too</label>
            <button class="btn ml-auto" [disabled]="busy()" (click)="saveTargets()">Save targets</button></div>
        }
      }
    </section>

    <section class="card mb-4 space-y-3">
      <h2 class="text-lg font-bold">Company rules</h2>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="ai" [(ngModel)]="rules.aiEnabled" [disabled]="!can('CRM.TEAM.EDIT')" /> Let my people use the AI assistant</label>
        <label><span class="label">Most AI requests an hour for the whole company</span><input type="number" min="1" max="10000" class="input" name="aiHour" [(ngModel)]="rules.aiPerHour" [disabled]="!can('CRM.TEAM.EDIT')" placeholder="Usual limit: 60" /></label>
        <label><span class="label">Largest discount a salesperson may give (%)</span><input type="number" min="0" max="100" step="any" class="input" name="disc" [(ngModel)]="rules.maxDiscount" [disabled]="!can('CRM.TEAM.EDIT')" placeholder="No limit" /></label>
      </div>
      <p class="text-sm text-slate-500">When AI is off, no one in your company can use it and the AI buttons disappear. A discount above the limit has to be approved by a manager (someone whose role has <b>Approve</b> under CRM → Pipeline) before the deal can be quoted or won, and the manager must be someone other than the deal's owner.</p>
      @if (can('CRM.TEAM.EDIT')) { <div class="text-right"><button class="btn" [disabled]="busy()" (click)="saveRules()">Save the rules</button></div> }
    </section>

    <section class="card mb-4 space-y-3">
      <div class="flex items-center gap-2"><h2 class="mr-auto text-lg font-bold">Lead forms</h2></div>
      <p class="text-sm text-slate-500">A form on your website (or anything that can post to an address) that makes a lead for you, with a follow-up due today. Someone who is already a lead or a customer is not added twice: the new enquiry is noted on them. Leads are given to one person, or shared out in turn among a team.</p>
      @if (secret(); as s) {
        <div class="space-y-2 rounded-lg bg-amber-50 p-3 dark:bg-amber-950">
          <div class="font-semibold">Copy this now. For safety it is not shown again.</div>
          <div class="text-sm">The address: <code class="break-all">{{ s.url }}</code></div>
          <textarea class="input font-mono text-xs" rows="9" readonly aria-label="Form code" [value]="s.html"></textarea>
          <div class="flex gap-2"><button class="btn-light" (click)="copy(s.url)">Copy the address</button><button class="btn-light" (click)="copy(s.html)">Copy the form code</button><button class="btn-light ml-auto" (click)="secret.set(null)">I have copied it</button></div>
        </div>
      }
      @for (f of forms(); track f.id) {
        <div class="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div class="mr-auto"><div class="font-semibold">{{ f.name }} <span class="badge" [class]="f.active ? 'badge-green' : ''">{{ f.active ? 'On' : 'Off' }}</span></div>
            <div class="text-xs text-slate-500">Source "{{ f.source }}" · to {{ f.teamName ? 'the team ' + f.teamName + ' in turn' : (f.owner || 'whoever made it') }} · {{ f.leads }} leads{{ f.lastUsedAt ? ' · last ' + f.lastUsedAt.slice(0, 16) : '' }} · secret starts {{ f.tokenPrefix }}…</div></div>
          @if (can('CRM.TEAM.EDIT')) {
            <button class="btn-light !py-1" (click)="toggleForm(f)">{{ f.active ? 'Switch off' : 'Switch on' }}</button>
            <button class="btn-light !py-1" (click)="newSecret(f)">New secret</button>
            <button class="btn-light !py-1" (click)="removeForm(f)">Delete</button>
          }
        </div>
      } @empty { <p class="py-2 text-center text-slate-400">No forms yet</p> }
      @if (can('CRM.TEAM.EDIT')) {
        <form class="grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4 dark:border-slate-800" (ngSubmit)="addForm()">
          <label><span class="label">Name</span><input class="input" name="fname" [(ngModel)]="form.name" required maxlength="80" placeholder="Website contact form" /></label>
          <label><span class="label">Source on the lead</span><input class="input" name="fsource" [(ngModel)]="form.source" required maxlength="60" placeholder="Website" /></label>
          <label><span class="label">Give the leads to</span><select class="input" name="fwho" [(ngModel)]="form.who"><option value="">Me</option>@for (t of teams(); track t.id) { <option [value]="'team:' + t.id">The team {{ t.name }}, in turn</option> }@for (p of people(); track p.email) { <option [value]="'user:' + p.email">{{ p.name }}</option> }</select></label>
          <label><span class="label">Thank-you page (optional)</span><input class="input" name="fthanks" [(ngModel)]="form.thankYouUrl" maxlength="300" placeholder="https://yoursite.com/thanks" /></label>
          <div class="text-right sm:col-span-4"><button class="btn" [disabled]="busy() || !form.name.trim() || !form.source.trim()">Make the form</button></div>
        </form>
      }
    </section>

    <section class="card mb-4 space-y-3">
      <h2 class="text-lg font-bold">Replies from customers</h2>
      <p class="text-sm text-slate-500">When a customer replies to an email you sent, the reply can be filed on them automatically, so the whole conversation is in one place. This needs a mail service that can pass incoming mail on to a web address (Postmark, Mailgun or SendGrid inbound routes), or an automation (Zapier, Make, n8n) that watches your inbox and posts each message. Mail from people who are not leads or customers is ignored. Akery does not read your mailbox itself.</p>
      @if (inbound(); as i) {
        <p>@if (i.configured) { Address made (secret starts {{ i.tokenPrefix }}…). {{ i.received }} message{{ i.received === 1 ? '' : 's' }} arrived, {{ i.filed }} {{ i.filed === 1 ? 'was' : 'were' }} filed{{ i.lastUsedAt ? '; the last on ' + i.lastUsedAt.slice(0, 16) : '' }}. } @else { No address yet. }</p>
      }
      @if (inboundSecret(); as url) {
        <div class="space-y-2 rounded-lg bg-amber-50 p-3 dark:bg-amber-950"><div class="font-semibold">Copy this now. For safety it is not shown again.</div>
          <code class="block break-all text-sm">{{ url }}</code>
          <p class="text-sm">Point your mail service's incoming-mail web address (webhook) at this. It understands the usual fields: <i>from, subject, text</i> and the message's id. A new message is filed against the lead or customer whose email address sent it.</p>
          <div class="flex gap-2"><button class="btn-light" (click)="copy(url)">Copy</button><button class="btn-light ml-auto" (click)="inboundSecret.set(null)">I have copied it</button></div></div>
      }
      @if (can('CRM.TEAM.EDIT')) { <button class="btn-light" [disabled]="busy()" (click)="makeInbound()">{{ inbound()?.configured ? 'Make a new address (the old one stops working)' : 'Make the address' }}</button> }
    </section>

    <section class="card space-y-3">
      <h2 class="text-lg font-bold">Morning email</h2>
      <p class="text-sm text-slate-500">Each morning, every salesperson with something due gets one email: follow-ups overdue or due today, and their deals going cold. Nobody is emailed when there is nothing to say. It is sent from your company's email (Settings → Email Configuration).</p>
      @if (can('CRM.TEAM.EDIT')) {
        <label class="flex items-center gap-2"><input type="checkbox" name="digest" [ngModel]="rules.digestEnabled" (ngModelChange)="setDigest($event)" /> Send the morning email to my salespeople</label>
      } @else { <p>The morning email is {{ rules.digestEnabled ? 'on' : 'off' }}.</p> }
      <div class="flex flex-wrap gap-2">
        <button class="btn-light" [disabled]="busy()" (click)="preview()">Show me what mine would say today</button>
        @if (can('CRM.TEAM.EDIT')) { <button class="btn-light" [disabled]="busy()" (click)="sendNow()">Send it now to everyone who has something due</button> }
      </div>
      @if (shown() !== undefined) { <pre class="max-h-72 overflow-auto rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-wrap dark:bg-slate-800/60">{{ shown() ?? 'Nothing is due, so no email would be sent today.' }}</pre> }
    </section>
  `,
})
export class CrmTeam extends Screen implements OnInit {
  readonly teams = signal<Team[]>([]);
  readonly people = signal<Person[]>([]);
  readonly mode = signal('OWN');
  readonly all = computed(() => this.mode() === 'ALL');
  readonly editing = signal<number | null>(null);
  readonly targets = signal<Targets | null>(null);
  readonly month = signal(new Date().toISOString().slice(0, 7));
  readonly forms = signal<Form[]>([]);
  readonly inbound = signal<Inbound | null>(null);
  readonly secret = signal<{ url: string; html: string } | null>(null);
  readonly inboundSecret = signal<string | null>(null);
  rules: Settings = { digestEnabled: false, aiEnabled: true, aiPerHour: null, maxDiscount: null };
  form = { name: '', source: '', who: '', thankYouUrl: '' };
  readonly shown = signal<string | null | undefined>(undefined);
  picks: Record<string, { on: boolean; lead: boolean }> = {};
  teamName = '';
  companyDraft: number | null = null;
  repeat = false;

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      const t = await this.get<{ teams: Team[]; people: Person[]; mode: string }>('/api/crm/teams');
      this.teams.set(t.teams);
      this.people.set(t.people);
      this.mode.set(t.mode);
      this.rules = { ...(await this.get<Settings>('/api/crm/settings')) };
      this.forms.set(await this.get<Form[]>('/api/crm/captures'));
      this.inbound.set(await this.get<Inbound>('/api/crm/inbound'));
      await this.loadTargets();
    });
  }

  private async loadTargets(): Promise<void> {
    const t = await this.get<Targets>(`/api/crm/targets?month=${this.month()}`);
    t.people.forEach(p => (p.draft = p.target));
    this.companyDraft = t.companyTarget;
    this.targets.set(t);
  }

  pickMonth(m: string): void {
    if (!/^\d{4}-\d\d$/.test(m)) return;
    this.month.set(m);
    this.run(() => this.loadTargets());
  }

  pct(won: number, target: number | null): number {
    return target && target > 0 ? Math.min(999, Math.round((won / target) * 100)) : 0;
  }

  async addTeam(): Promise<void> {
    if (await this.send('post', '/api/crm/teams', { name: this.teamName.trim() }, 'Team added')) this.teamName = '';
  }

  edit(t: Team): void {
    if (this.editing() === t.id) return this.editing.set(null);
    this.picks = Object.fromEntries(this.people().map(p => {
      const m = t.members.find(x => x.email.toLowerCase() === p.email.toLowerCase());
      return [p.email, { on: !!m, lead: !!m?.isLead }];
    }));
    this.editing.set(t.id);
  }

  async saveMembers(t: Team): Promise<void> {
    const members = this.people().filter(p => this.picks[p.email].on).map(p => ({ email: p.email, lead: this.picks[p.email].lead }));
    if (await this.send('put', `/api/crm/teams/${t.id}/members`, { members }, 'Team saved')) this.editing.set(null);
  }

  async removeTeam(t: Team): Promise<void> {
    if (!confirm(`Delete the team ${t.name}? The people stay; only the team goes.`)) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.delete(`/api/crm/teams/${t.id}`));
      this.toast.success('Team deleted');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  async saveTargets(): Promise<void> {
    const t = this.targets()!;
    const months = this.repeat ? 12 : 1;
    this.busy.set(true);
    try {
      if (this.all() && this.companyDraft !== null && this.companyDraft !== t.companyTarget) {
        await firstValueFrom(this.http.put('/api/crm/targets', { month: t.month, amount: this.companyDraft, months }));
      }
      for (const r of t.people.filter(p => p.draft !== undefined && p.draft !== null && (p.draft !== p.target || this.repeat))) {
        await firstValueFrom(this.http.put('/api/crm/targets', { month: t.month, owner: r.email, amount: r.draft, months }));
      }
      this.toast.success('Targets saved');
      await this.loadTargets();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** The settings are saved together, so none is lost when another is changed. */
  async saveRules(done = 'Saved'): Promise<boolean> {
    const body = { digestEnabled: !!this.rules.digestEnabled, aiEnabled: !!this.rules.aiEnabled, aiPerHour: this.rules.aiPerHour || null, maxDiscount: this.rules.maxDiscount === null || this.rules.maxDiscount === undefined || (this.rules.maxDiscount as unknown) === '' ? null : Number(this.rules.maxDiscount) };
    return this.send('put', '/api/crm/settings', body, done);
  }

  async setDigest(on: boolean): Promise<void> {
    this.rules.digestEnabled = on;
    await this.saveRules(on ? 'Morning email is on' : 'Morning email is off');
  }

  async copy(text: string): Promise<void> {
    await navigator.clipboard.writeText(text);
    this.toast.success('Copied');
  }

  private showForm(token: string): void {
    const url = `${location.origin}/api/public/crm-capture/${token}`;
    const html = `<form action="${url}" method="post">
  <input name="name" placeholder="Your name" required>
  <input name="phone" placeholder="Phone">
  <input name="email" type="email" placeholder="Email">
  <textarea name="message" placeholder="How can we help?"></textarea>
  <input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
  <button>Send</button>
</form>`;
    this.secret.set({ url, html });
  }

  async addForm(): Promise<void> {
    const f = this.form;
    const body = { name: f.name.trim(), source: f.source.trim(), thankYouUrl: f.thankYouUrl.trim() || null, teamId: f.who.startsWith('team:') ? Number(f.who.slice(5)) : null, owner: f.who.startsWith('user:') ? f.who.slice(5) : null };
    this.busy.set(true);
    try {
      const made = await firstValueFrom(this.http.post<{ token: string }>('/api/crm/captures', body));
      this.showForm(made.token);
      this.form = { name: '', source: '', who: '', thankYouUrl: '' };
      this.toast.success('Form made');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  async newSecret(f: Form): Promise<void> {
    if (!confirm('Make a new secret for "' + f.name + '"? The form on your website stops working until you paste the new code into it.')) return;
    this.busy.set(true);
    try {
      this.showForm((await firstValueFrom(this.http.post<{ token: string }>(`/api/crm/captures/${f.id}/new-secret`, {}))).token);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  toggleForm(f: Form): void {
    this.send('put', `/api/crm/captures/${f.id}`, { name: f.name, source: f.source, teamId: f.teamId, owner: f.owner, thankYouUrl: f.thankYouUrl, active: !f.active }, f.active ? 'Switched off' : 'Switched on');
  }

  async removeForm(f: Form): Promise<void> {
    if (!confirm('Delete the form "' + f.name + '"? Leads it already made stay.')) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.delete(`/api/crm/captures/${f.id}`));
      this.toast.success('Form deleted');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  async makeInbound(): Promise<void> {
    if (this.inbound()?.configured && !confirm('Make a new address? The old one stops working, so update your mail service.')) return;
    this.busy.set(true);
    try {
      this.inboundSecret.set(`${location.origin}/api/public/crm-email/${(await firstValueFrom(this.http.post<{ token: string }>('/api/crm/inbound/new-secret', {}))).token}`);
      this.inbound.set(await this.get<Inbound>('/api/crm/inbound'));
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  async preview(): Promise<void> {
    await this.run(async () => this.shown.set((await this.get<{ text: string | null }>('/api/crm/digest/preview')).text));
  }

  async sendNow(): Promise<void> {
    if (!confirm('Send today\'s email now to every salesperson who has something due?')) return;
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<{ sent: number; nothingToSay: number }>('/api/crm/digest/send', {}));
      this.toast.success(`Sent ${r.sent} email${r.sent === 1 ? '' : 's'}. ${r.nothingToSay} had nothing due.`);
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
