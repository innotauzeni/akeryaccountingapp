import { DecimalPipe } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Screen } from './base';

interface Project { id: number; code: string; name: string; partyId: number | null; customer: string | null; status: string; startDate: string | null; endDate: string | null; contractValue: number; costBudget: number; income: number; cost: number; hours: number; timeCost: number; openTasks: number }
interface View { project: Project; tasks: { id: number; title: string; assignee: string | null; dueDate: string | null; done: number | boolean }[]; time: { workDate: string; person: string; hours: number; hourlyCost: number; note: string | null }[]; entries: { date: string; number: string; description: string; account: string; accountType: string; amount: number }[] }

@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    @if (!view()) {
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Projects</h1><p class="text-slate-500">Tag invoices, bills and expenses with a project's cost centre to see what it earns</p></div>
        @if (can('PRJ.PROJECT.CREATE')) { <button class="btn" (click)="edit(null)">+ New project</button> }</div>
    } @else {
      <div class="page-head"><button class="btn-light" (click)="view.set(null)">← Projects</button>
        <div class="mr-auto"><h1 class="text-2xl font-bold">{{ view()!.project.code }} · {{ view()!.project.name }}</h1><p class="text-slate-500">{{ view()!.project.customer ?? 'No customer' }}</p></div>
        <span class="badge badge-amber">{{ view()!.project.status }}</span>
        @if (can('PRJ.PROJECT.EDIT') && can('AR.INVOICE.CREATE')) { <button class="btn" (click)="bill()">Bill time</button> }
        @if (can('PRJ.PROJECT.EDIT')) { <button class="btn-light" (click)="edit(view()!.project)">Edit</button> }</div>
    }

    @if (form(); as f) {
      <form class="card mb-4 grid gap-2 sm:grid-cols-4" (ngSubmit)="save()">
        <label><span class="label">Code</span><input class="input" name="code" [(ngModel)]="f.code" required maxlength="20" [disabled]="!!f.id" /></label>
        <label class="sm:col-span-2"><span class="label">Name</span><input class="input" name="pname" [(ngModel)]="f.name" required maxlength="150" /></label>
        <label><span class="label">Status</span><select class="input" name="status" [(ngModel)]="f.status"><option value="PLANNED">Planned</option><option value="ACTIVE">Active</option><option value="ON_HOLD">On hold</option><option value="DONE">Done</option><option value="CANCELLED">Cancelled</option></select></label>
        <label><span class="label">Customer</span><select class="input" name="party" [(ngModel)]="f.partyId"><option [ngValue]="null">—</option>@for (c of customers(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
        <label><span class="label">Contract value</span><input type="number" step="any" min="0" class="input" name="value" [(ngModel)]="f.contractValue" /></label>
        <label><span class="label">Cost budget</span><input type="number" step="any" min="0" class="input" name="budget" [(ngModel)]="f.costBudget" /></label>
        <span class="grid grid-cols-2 gap-2"><label><span class="label">Starts</span><input type="date" class="input" name="start" [(ngModel)]="f.startDate" /></label><label><span class="label">Ends</span><input type="date" class="input" name="end" [(ngModel)]="f.endDate" /></label></span>
        <div class="text-right sm:col-span-4"><button type="button" class="btn-light" (click)="form.set(null)">Cancel</button> <button class="btn" [disabled]="busy()">Save</button></div>
      </form>
    }

    @if (!view()) {
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        @for (p of projects(); track p.id) {
          <button class="card cursor-pointer text-left transition hover:shadow-lg" (click)="open(p.id)">
            <div class="flex justify-between"><strong>{{ p.code }} · {{ p.name }}</strong><span class="badge">{{ p.status }}</span></div>
            <div class="text-xs text-slate-500">{{ p.customer }}</div>
            <div class="mt-2 grid grid-cols-3 text-center tabular-nums">
              <div><div class="text-xs text-slate-400">Income</div><div class="font-bold">{{ p.income | number: '1.0-0' }}</div></div>
              <div><div class="text-xs text-slate-400">Cost</div><div class="font-bold">{{ p.cost | number: '1.0-0' }}</div></div>
              <div><div class="text-xs text-slate-400">Profit</div><div class="font-bold" [class.text-red-600]="p.income < p.cost" [class.text-emerald-600]="p.income > p.cost">{{ p.income - p.cost | number: '1.0-0' }}</div></div>
            </div>
            @if (p.costBudget) { <div class="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div class="h-full" [class]="p.cost > p.costBudget ? 'bg-red-500' : 'bg-emerald-500'" [style.width.%]="share(p.cost, p.costBudget)"></div></div>
              <div class="text-xs text-slate-400">{{ share(p.cost, p.costBudget) | number: '1.0-0' }}% of cost budget · {{ p.openTasks }} open tasks</div> }
          </button>
        } @empty { <p class="card col-span-full py-10 text-center text-slate-400">No projects yet</p> }
      </div>
    } @else {
      <div class="mb-4 grid gap-3 sm:grid-cols-4">
        <div class="card"><div class="text-slate-500">Income so far</div><div class="text-2xl font-bold">{{ view()!.project.income | number: '1.2-2' }}</div><div class="text-xs text-slate-400">of {{ view()!.project.contractValue | number: '1.2-2' }} contract</div></div>
        <div class="card"><div class="text-slate-500">Cost in the books</div><div class="text-2xl font-bold">{{ view()!.project.cost | number: '1.2-2' }}</div><div class="text-xs text-slate-400">budget {{ view()!.project.costBudget | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Profit</div><div class="text-2xl font-bold">{{ view()!.project.income - view()!.project.cost | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Time recorded</div><div class="text-2xl font-bold">{{ view()!.project.hours | number }} h</div><div class="text-xs text-slate-400">costing {{ view()!.project.timeCost | number: '1.2-2' }} (not posted)</div></div>
      </div>
      <div class="grid items-start gap-4 lg:grid-cols-2">
        <section class="card">
          <h2 class="mb-2 font-bold">Tasks</h2>
          @for (t of view()!.tasks; track t.id) {
            <label class="flex items-center gap-2 py-1"><input type="checkbox" [checked]="!!t.done" [disabled]="!can('PRJ.PROJECT.EDIT')" (change)="toggle(t.id)" /><span class="mr-auto" [class.line-through]="t.done">{{ t.title }}</span><span class="text-xs text-slate-400">{{ t.assignee }} {{ t.dueDate }}</span></label>
          }
          @if (can('PRJ.PROJECT.EDIT')) { <form class="mt-2 flex gap-2" (ngSubmit)="addTask()"><input class="input" name="task" [(ngModel)]="task.title" placeholder="New task" required /><input class="input !w-32" name="assignee" [(ngModel)]="task.assignee" placeholder="Who" /><button class="btn">Add</button></form> }
        </section>
        <section class="card">
          <h2 class="mb-2 font-bold">Time</h2>
          @if (can('PRJ.PROJECT.EDIT')) { <form class="mb-2 flex flex-wrap gap-2" (ngSubmit)="addTime()"><input type="date" class="input !w-auto" name="date" [(ngModel)]="work.workDate" required /><input class="input !w-32" name="person" [(ngModel)]="work.person" placeholder="Person" required /><input type="number" step="any" min="0" class="input !w-20" name="hours" [(ngModel)]="work.hours" placeholder="Hours" required /><input type="number" step="any" min="0" class="input !w-24" name="rate" [(ngModel)]="work.hourlyCost" placeholder="Cost/h" required /><button class="btn">Add</button></form> }
          @for (t of view()!.time; track $index) { <div class="flex justify-between border-t border-slate-100 py-1 dark:border-slate-800"><span>{{ t.workDate }} · {{ t.person }}</span><span>{{ t.hours | number }} h × {{ t.hourlyCost | number: '1.2-2' }}</span></div> }
        </section>
      </div>
      <h2 class="mt-4 mb-2 font-bold">Entries in the books</h2>
      <div class="card overflow-x-auto !p-0"><table class="w-full text-left"><tbody>
        @for (e of view()!.entries; track $index) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-1.5">{{ e.date }}</td><td class="px-3">{{ e.number }}</td><td class="px-3">{{ e.description }}</td><td class="px-3">{{ e.account }}</td><td class="px-3 text-right" [class.text-emerald-600]="e.accountType === 'INCOME'">{{ e.accountType === 'INCOME' ? '+' : '−' }}{{ e.amount | number: '1.2-2' }}</td></tr> }
        @empty { <tr><td class="px-3 py-8 text-center text-slate-400">Choose this project's cost centre ({{ view()!.project.code }}) on invoices, bills and expenses</td></tr> }
      </tbody></table></div>
    }
  `,
})
export class Projects extends Screen implements OnInit {
  readonly projects = signal<Project[]>([]);
  readonly customers = signal<{ id: number; name: string }[]>([]);
  readonly view = signal<View | null>(null);
  readonly form = signal<any>(null);
  task = { title: '', assignee: '' };
  work = { workDate: this.today, person: '', hours: null as number | null, hourlyCost: null as number | null };

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      const found = await this.get<{ projects: Project[]; customers: { id: number; name: string }[] }>('/api/projects');
      this.projects.set(found.projects);
      this.customers.set(found.customers);
      const open = this.view();
      if (open) this.view.set(await this.get<View>(`/api/projects/${open.project.id}`));
    });
  }

  open(id: number): Promise<void> {
    return this.run(async () => this.view.set(await this.get<View>(`/api/projects/${id}`)));
  }

  edit(p: Project | null): void {
    this.form.set(p ? { ...p } : { code: '', name: '', partyId: null, status: 'ACTIVE', startDate: this.today, endDate: null, contractValue: 0, costBudget: 0 });
  }

  async save(): Promise<void> {
    const f = this.form();
    if (await this.send(f.id ? 'put' : 'post', f.id ? `/api/projects/${f.id}` : '/api/projects', f)) this.form.set(null);
  }

  share(part: number, whole: number): number {
    return Math.min(100, Math.max(0, (part / whole) * 100));
  }

  toggle(task: number): void {
    this.send('post', `/api/projects/${this.view()!.project.id}/tasks/${task}/toggle`, {});
  }

  async addTask(): Promise<void> {
    if (await this.send('post', `/api/projects/${this.view()!.project.id}/tasks`, this.task)) this.task = { title: '', assignee: '' };
  }

  bill(): Promise<void> {
    return this.run(async () => {
      const id = this.view()!.project.id;
      const found = await this.get<{ hours: number; hourlyRate: number }>(`/api/projects/${id}/unbilled`);
      if (!found.hours) {
        this.toast.error('There is no unbilled time');
        return;
      }
      const rate = Number(prompt(`${found.hours} unbilled hours. What do you charge per hour?`, String(found.hourlyRate || '')));
      if (rate > 0) await this.send('post', `/api/projects/${id}/bill`, { date: this.today, hourlyRate: rate }, 'Draft invoice made. Check and post it under Sales > Invoices');
    });
  }

  async addTime(): Promise<void> {
    if (await this.send('post', `/api/projects/${this.view()!.project.id}/time`, this.work)) this.work.hours = null;
  }
}
