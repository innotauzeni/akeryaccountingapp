import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Step { name: string; approverType: 'ROLE' | 'USER'; approverIds: number[]; requiredCount: number; allowSelf: boolean }
interface Options { documentTypes: { id: string; name: string }[]; branches: { id: number; name: string }[]; roles: { id: number; name: string }[]; users: { id: number; name: string }[] }

@Component({
  imports: [FormsModule, FormHead, Icon, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl">
      <app-form-head icon="check" [title]="id ? 'Edit approval rule' : 'Create approval rule'" subtitle="Document type, amount limits and approval steps"
        back="/m/approval-rules" backLabel="Back to approval matrix" />
      @if (options(); as o) {
        <form class="space-y-4" (ngSubmit)="save()">
          @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
          <fieldset class="section" [disabled]="!canSave">
            <h2>Rule details</h2>
            <div class="grid gap-4 md:grid-cols-2">
              <label class="md:col-span-2"><span class="label">Rule name *</span><input class="input" name="name" [(ngModel)]="form.name" required maxlength="100" /></label>
              <label><span class="label">Document type *</span>
                <select class="input" name="documentType" [(ngModel)]="form.documentType" required>
                  @for (t of o.documentTypes; track t.id) { <option [value]="t.id">{{ t.name }}</option> }
                </select></label>
              <label><span class="label">Priority</span><input type="number" min="0" class="input" name="priority" [(ngModel)]="form.priority" required />
                <span class="hint">The higher priority wins when several rules match</span></label>
              <label><span class="label">Company scope</span>
                <select class="input" name="scope" [(ngModel)]="form.scope" (ngModelChange)="form.branchId = null">
                  <option value="COMPANY">This company</option>
                  <option value="ORGANISATION">Organisation-wide (all companies)</option>
                </select></label>
              <label><span class="label">Branch scope</span>
                <select class="input" name="branchId" [(ngModel)]="form.branchId" [disabled]="form.scope === 'ORGANISATION'">
                  <option [ngValue]="null">All branches</option>
                  @for (b of o.branches; track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
                </select></label>
              <label class="md:col-span-2"><span class="label">Description</span><textarea class="input" rows="2" name="description" [(ngModel)]="form.description" maxlength="250"></textarea></label>
              <label><span class="label">Minimum amount (base currency)</span><input type="number" min="0" step="any" class="input" name="minAmount" [(ngModel)]="form.minAmount" required /></label>
              <label><span class="label">Maximum amount</span><input type="number" min="0" step="any" class="input" name="maxAmount" [(ngModel)]="form.maxAmount" placeholder="No limit" /></label>
              <label class="flex items-center gap-2"><input type="checkbox" name="active" [(ngModel)]="form.active" /> Active</label>
              <label class="flex items-center gap-2"><input type="checkbox" name="defaultRule" [(ngModel)]="form.defaultRule" /> Default rule (used only when no other rule matches)</label>
            </div>
          </fieldset>

          <fieldset class="section" [disabled]="!canSave">
            <h2>Approval steps</h2>
            <div class="space-y-3">
              @for (s of form.steps; track s; let i = $index) {
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/40">
                  <div class="mb-3 flex items-center gap-1">
                    <span class="mr-auto font-bold">Step {{ i + 1 }}</span>
                    <button type="button" class="btn-icon" aria-label="Move step up" [disabled]="i === 0" (click)="move(i, -1)">↑</button>
                    <button type="button" class="btn-icon" aria-label="Move step down" [disabled]="i === form.steps.length - 1" (click)="move(i, 1)">↓</button>
                    <button type="button" class="btn-icon !text-red-600" aria-label="Remove step" [disabled]="form.steps.length === 1" (click)="form.steps.splice(i, 1)"><app-icon name="trash" /></button>
                  </div>
                  <div class="grid gap-4 md:grid-cols-3">
                    <label><span class="label">Step name *</span><input class="input" [name]="'stepName' + i" [attr.name]="'stepName' + i" [(ngModel)]="s.name" required maxlength="80" /></label>
                    <label><span class="label">Approver type *</span>
                      <select class="input" [name]="'type' + i" [attr.name]="'type' + i" [(ngModel)]="s.approverType" (ngModelChange)="s.approverIds = []">
                        <option value="ROLE">Roles</option><option value="USER">Named users</option>
                      </select></label>
                    <label><span class="label">Approvals needed</span><input type="number" min="1" max="20" class="input" [name]="'count' + i" [(ngModel)]="s.requiredCount" required /></label>
                  </div>
                  <div class="mt-3">
                    <span class="label">Approvers *</span>
                    <div class="flex flex-wrap gap-2">
                      @for (a of s.approverType === 'ROLE' ? o.roles : o.users; track a.id) {
                        <button type="button" class="rounded-full border px-3 py-1.5 transition cursor-pointer" [attr.aria-pressed]="s.approverIds.includes(a.id)"
                          [class]="s.approverIds.includes(a.id) ? 'border-transparent text-white bg-[var(--primary)]' : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'"
                          (click)="toggle(s, a.id)">{{ s.approverIds.includes(a.id) ? '✓ ' : '' }}{{ a.name }}</button>
                      }
                    </div>
                    <span class="hint">{{ s.approverType === 'ROLE' ? 'Any user holding a selected role in that branch can approve this step.' : 'Only the selected people can approve this step.' }}</span>
                  </div>
                  <label class="mt-3 flex items-center gap-2"><input type="checkbox" [name]="'self' + i" [(ngModel)]="s.allowSelf" /> Allow the submitter to approve their own document</label>
                </div>
              }
              <button type="button" class="btn-light" (click)="form.steps.push(blank(form.steps.length + 1))"><app-icon name="plus" /> Add step</button>
            </div>
          </fieldset>

          <div class="flex justify-end gap-2">
            <a routerLink="/m/approval-rules" class="btn-light">Cancel</a>
            @if (canSave) { <button class="btn" [disabled]="busy()"><app-icon name="check" /> {{ id ? 'Save rule' : 'Create rule' }}</button> }
          </div>
        </form>
      }
    </div>
  `,
})
export class RuleForm implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id')) || 0;
  readonly canSave = inject(Session).can(this.id ? 'APR.RULE.EDIT' : 'APR.RULE.CREATE');
  readonly options = signal<Options | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  form = {
    name: '', documentType: '', priority: 100, description: '', scope: 'COMPANY', branchId: null as number | null,
    minAmount: 0, maxAmount: null as number | null, active: true, defaultRule: false, steps: [this.blank(1)] as Step[],
  };

  async ngOnInit(): Promise<void> {
    try {
      const options = await firstValueFrom(this.http.get<Options>('/api/approval-rules/options'));
      if (this.id) this.form = await firstValueFrom(this.http.get<typeof this.form>(`/api/approval-rules/${this.id}`));
      else this.form.documentType = options.documentTypes[0]?.id ?? '';
      this.options.set(options);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  blank(number: number): Step {
    return { name: `Level ${number}`, approverType: 'ROLE', approverIds: [], requiredCount: 1, allowSelf: false };
  }

  toggle(step: Step, id: number): void {
    step.approverIds = step.approverIds.includes(id) ? step.approverIds.filter(x => x !== id) : [...step.approverIds, id];
  }

  move(index: number, by: number): void {
    const [step] = this.form.steps.splice(index, 1);
    this.form.steps.splice(index + by, 0, step);
  }

  async save(): Promise<void> {
    this.error.set('');
    const empty = this.form.steps.findIndex(s => !s.approverIds.length);
    if (empty >= 0) {
      this.error.set(`Choose at least one approver for step ${empty + 1}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.id
        ? this.http.put(`/api/approval-rules/${this.id}`, this.form)
        : this.http.post('/api/approval-rules', this.form));
      this.toast.success('Approval rule saved');
      await this.router.navigateByUrl('/m/approval-rules');
    } catch (e) {
      this.error.set(message(e));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      this.busy.set(false);
    }
  }
}
