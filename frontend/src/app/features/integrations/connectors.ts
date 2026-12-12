import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Connector { id: number; name: string; description: string | null; spec: string; active: boolean; branchId: number | null; updatedAt: string; processed: number; failed: number }
interface LogRow { id: number; key: string | null; status: string; error: string | null; result: string | null; by: string; at: string }

interface Starter { name: string; sample: string; spec: object }

const STARTERS: Starter[] = [
  {
    name: 'Customers from another system',
    sample: '{"customers":[{"id":"C-100","name":"Acme Traders","email":"accounts@acme.example","phone":"0771234567","creditLimit":"5,000.00","terms":14},{"id":"C-101","name":"Bright Stores","creditLimit":2500}]}',
    spec: {
      itemsPath: 'customers', key: '{{id}}',
      steps: [{ method: 'POST', path: '/api/customers', body: { name: '{{name}}', email: '{{email}}', phone: '{{phone}}', creditLimit: '{{creditLimit|number|default:0}}', paymentTermsDays: '{{terms|int|default:30}}', active: true } }],
    },
  },
  {
    name: 'Suppliers from another system',
    sample: '{"suppliers":[{"id":"S-1","name":"Eastern Mills","email":"sales@eastern.example","phone":"0772223333"}]}',
    spec: {
      itemsPath: 'suppliers', key: '{{id}}',
      steps: [{ method: 'POST', path: '/api/suppliers', body: { name: '{{name}}', email: '{{email}}', phone: '{{phone}}', paymentTermsDays: '{{terms|int|default:30}}', active: true } }],
    },
  },
  {
    name: 'Products from another system',
    sample: '[{"sku":"FLR-50","title":"Flour 50 kg","price":"32.50","cost":"28"}]',
    spec: {
      key: '{{sku}}',
      steps: [{ method: 'POST', path: '/api/products', body: { code: '{{sku}}', name: '{{title}}', productType: 'GOODS', salesPrice: '{{price|number|default:0}}', purchasePrice: '{{cost|number|default:0}}', trackStock: true, active: true } }],
    },
  },
  {
    name: 'Sales invoice with lines, posted',
    sample: '{"orders":[{"number":"WEB-5001","date":"12/12/2026","customer":{"name":"Acme Traders"},"currency":"USD","items":[{"description":"Flour 50 kg","qty":4,"price":"32.50"},{"description":"Delivery","qty":1,"price":"10"}]}]}',
    spec: {
      itemsPath: 'orders', key: '{{number}}',
      steps: [
        { method: 'GET', path: '/api/customers?q={{customer.name|urlencode}}' },
        { method: 'POST', path: '/api/trade/invoices', body: { partyId: '{{steps[0].items[0].id}}', documentDate: '{{date|date}}', currencyCode: '{{currency|default:USD}}', taxInclusive: false, reference: '{{number}}', lines: { $each: 'items', as: { description: '{{description}}', quantity: '{{qty|number}}', unitPrice: '{{price|number}}' } } } },
        { method: 'POST', path: '/api/trade/invoices/{{steps[1].id}}/post' },
      ],
    },
  },
];

/** Joins this system to another one without code: the other system posts its JSON, and the steps turn it into calls to this system's API. */
@Component({
  imports: [FormsModule, FormHead],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="globe" title="Connectors" subtitle="Receive data from any other system and turn it into customers, invoices and more, without writing code" />
      <section class="section text-sm">
        <h2>How another system uses a connector</h2>
        <ol class="list-decimal space-y-1 pl-5">
          <li>Make a <b>system key</b> (Settings → System Keys). The key acts as the person who made it, so it can do only what that person may.</li>
          <li>Make a connector below. Say how the other system's fields map to ours.</li>
          <li>The other system sends its JSON to the connector's address, with the key: <code class="break-all">POST {{ origin }}/api/inbound/&lt;number&gt;</code> and the header <code>Authorization: Bearer &lt;key&gt;</code>.</li>
          <li>Every item is dealt with on its own and answered: done, skipped (already seen) or failed with the reason. An item with a <code>key</code> is never done twice, so the other system may safely send it again.</li>
        </ol>
      </section>

      <section class="section">
        <h2>Your connectors</h2>
        @for (c of connectors(); track c.id) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
            <div class="mr-auto">
              <div class="font-medium">{{ c.name }} @if (!c.active) { <span class="badge badge-red">off</span> } <span class="text-xs font-normal text-slate-400">number {{ c.id }}</span></div>
              <div class="text-xs break-all text-slate-400">{{ origin }}/api/inbound/{{ c.id }} · {{ c.processed }} done, {{ c.failed }} failed</div>
            </div>
            <button class="btn-light" (click)="activity(c)">Activity</button>
            @if (can('EDIT')) { <button class="btn-light" (click)="edit(c)">Edit</button> }
            @if (can('DELETE')) { <button class="btn-light" (click)="remove(c)">Delete</button> }
          </div>
        } @empty { <p class="text-slate-500">No connectors yet.</p> }
        @if (log().length) {
          <h3 class="mt-4 font-bold">Activity: {{ logOf() }}</h3>
          <div class="overflow-x-auto"><table class="mt-1 w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">When (UTC)</th><th class="p-2">Key</th><th class="p-2">Result</th><th class="p-2">By</th></tr></thead>
            <tbody>@for (l of log(); track l.id) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 text-xs">{{ l.at.slice(0, 19) }}</td><td class="p-2 font-mono text-xs">{{ l.key }}</td>
              <td class="p-2"><span class="badge" [class]="l.status === 'OK' ? 'badge-green' : l.status === 'FAILED' ? 'badge-red' : 'badge-amber'">{{ l.status }}</span> <span class="text-xs">{{ l.error }}</span></td><td class="p-2 text-xs">{{ l.by }}</td></tr> }</tbody></table></div>
        }
      </section>

      @if (can('CREATE') || form.id) {
        <form class="section" (ngSubmit)="save()">
          <h2>{{ form.id ? 'Edit connector' : 'New connector' }}</h2>
          @if (!form.id) {
            <label class="mb-3 block"><span class="label">Start from</span>
              <select class="input !w-80" name="starter" [ngModel]="''" (ngModelChange)="useStarter($event)"><option value="">An empty definition</option>@for (s of starters; track s.name; let i = $index) { <option [value]="i">{{ s.name }}</option> }</select></label>
          }
          <div class="grid gap-3 md:grid-cols-3">
            <label><span class="label">Name</span><input class="input" name="name" [(ngModel)]="form.name" required maxlength="80" /></label>
            <label class="md:col-span-2"><span class="label">What it is for</span><input class="input" name="description" [(ngModel)]="form.description" maxlength="300" /></label>
            <label><span class="label">Branch the documents belong to</span>
              <select class="input" name="branch" [(ngModel)]="form.branchId"><option [ngValue]="null">The branch the other system names</option>@for (b of branches(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }</select></label>
            <label class="flex items-center gap-2 pt-6"><input type="checkbox" name="active" [(ngModel)]="form.active" /> Switched on</label>
          </div>
          <label class="mt-3 block"><span class="label">Definition (JSON)</span>
            <textarea class="input font-mono text-xs" rows="16" name="spec" [(ngModel)]="form.spec" spellcheck="false"></textarea></label>
          <details class="mt-2 text-sm"><summary class="cursor-pointer font-medium">How to write the definition</summary>
            <div class="mt-2 space-y-2 text-slate-600 dark:text-slate-300">
              <p><code>itemsPath</code>: where the list is in the other system's JSON (leave out if it sends a list, or one item). <code>key</code>: what makes an item unique, so it is never done twice.</p>
              <p><code>steps</code>: the calls to make for each item, in order. Each has a <code>method</code>, a <code>path</code> (this system's own API, for example <code>/api/customers</code>) and a <code>body</code>. A step may have <code>when</code> to run only if a field is present.</p>
              <p>{{ help1 }}</p>
              <p>{{ help2 }}</p>
              <p>A field that comes out empty is left out. Anything this system's screens can do can be done by a step, because a step calls the same API.</p>
            </div></details>
          <label class="mt-3 block"><span class="label">A sample of what the other system sends (JSON)</span>
            <textarea class="input font-mono text-xs" rows="6" name="sample" [(ngModel)]="sample" spellcheck="false"></textarea></label>
          <div class="mt-3 flex flex-wrap gap-2">
            <button type="button" class="btn-light" (click)="tryIt()">Try it on the sample (sends nothing)</button>
            <button class="btn">Save connector</button>
            @if (form.id) { <button type="button" class="btn-light" (click)="reset()">Cancel</button> }
          </div>
          @if (preview()) { <pre class="mt-3 max-h-96 overflow-auto rounded-lg bg-slate-100 p-3 text-xs dark:bg-slate-800">{{ preview() }}</pre> }
        </form>
      }
    </div>
  `,
})
export class Connectors implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly origin = window.location.origin;
  readonly help1 = 'In a path or body, double braces around a name give the item\'s field: {{name}}. {{customer.address.city}} goes deeper. {{^.batchId}} reads from the whole document. {{steps[0].id}} reads the answer of an earlier step. A number stays a number when it stands alone in a value.';
  readonly help2 = 'Filters after a bar: upper, lower, trim, number, int, round:2, abs, neg, date, bool, default:x, map:A=1;B=2, replace:x:y, urlencode. For a list of lines write {"$each": "items", "as": { ... }}, where as is what to send for each line.';
  readonly starters = STARTERS;
  readonly connectors = signal<Connector[]>([]);
  readonly log = signal<LogRow[]>([]);
  readonly logOf = signal('');
  readonly preview = signal('');
  readonly branches = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.branches ?? []);
  form = this.blank();
  sample = '';

  ngOnInit(): void {
    this.load();
  }

  can(action: string): boolean {
    return this.session.can('SET.CONNECTOR.' + action);
  }

  private blank() {
    return { id: 0, name: '', description: '', spec: '{\n  "steps": [\n    { "method": "POST", "path": "/api/customers", "body": { "name": "{{name}}" } }\n  ]\n}', active: true, branchId: null as number | null };
  }

  useStarter(i: string): void {
    const s = STARTERS[Number(i)];
    if (!s) return;
    this.form.name = this.form.name || s.name;
    this.form.spec = JSON.stringify(s.spec, null, 2);
    this.sample = JSON.stringify(JSON.parse(s.sample), null, 2);
    this.preview.set('');
  }

  edit(c: Connector): void {
    this.form = { id: c.id, name: c.name, description: c.description ?? '', spec: c.spec, active: c.active, branchId: c.branchId };
    this.preview.set('');
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }

  reset(): void {
    this.form = this.blank();
    this.sample = '';
    this.preview.set('');
  }

  async tryIt(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.post<unknown>('/api/connectors/try', { spec: this.form.spec, sample: this.sample }));
      this.preview.set(JSON.stringify(r, null, 2));
    } catch (e) {
      this.preview.set('');
      this.toast.error(message(e));
    }
  }

  async save(): Promise<void> {
    const { id, ...body } = this.form;
    try {
      if (id) await firstValueFrom(this.http.put(`/api/connectors/${id}`, body));
      else await firstValueFrom(this.http.post('/api/connectors', body));
      this.toast.success('Saved');
      this.reset();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async remove(c: Connector): Promise<void> {
    if (!confirm(`Delete ${c.name}? Its activity list goes with it.`)) return;
    try {
      await firstValueFrom(this.http.delete(`/api/connectors/${c.id}`));
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async activity(c: Connector): Promise<void> {
    this.logOf.set(c.name);
    try {
      this.log.set(await firstValueFrom(this.http.get<LogRow[]>(`/api/connectors/${c.id}/log`)));
      if (!this.log().length) this.toast.success('Nothing has come in yet');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    try {
      this.connectors.set(await firstValueFrom(this.http.get<Connector[]>('/api/connectors')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
