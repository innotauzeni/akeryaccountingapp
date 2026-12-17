import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';
import { Folder, Options } from './library';

/** Folders (and who may see them) and the routes a document follows to be approved and signed. */
@Component({
  imports: [FormsModule, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Folders and approval routes</h1><p class="text-slate-500">Who may see what, and who approves and signs</p></div>
      <a class="btn-light" routerLink="/documents">Library</a></div>
    <div class="grid items-start gap-4 xl:grid-cols-2">
      <section class="card space-y-3">
        <h2 class="text-lg font-bold">Folders</h2>
        @for (f of options()?.folders ?? []; track f.id) {
          <div class="flex items-center gap-2 border-t border-slate-100 py-1.5 dark:border-slate-800"><span class="mr-auto">{{ f.restricted ? '🔒' : '📁' }} {{ f.path }}
            @if (f.restricted) { <span class="text-xs text-slate-500">· {{ who(f) }}</span> } @if (f.retentionYears) { <span class="text-xs text-slate-500">· kept {{ f.retentionYears }} years</span> }</span>
            <button class="btn-light !py-1" (click)="editFolder(f)">Edit</button></div>
        }
        <form class="space-y-2 border-t-2 border-slate-200 pt-3 dark:border-slate-700" (ngSubmit)="saveFolder()">
          <h3 class="font-bold">{{ folder.id ? 'Change folder' : 'New folder' }}</h3>
          <div class="grid gap-2 sm:grid-cols-2">
            <label><span class="label">Name (a department, for example Human Resources)</span><input class="input" name="foldername" [(ngModel)]="folder.name" required maxlength="120" /></label>
            <label><span class="label">Inside</span><select class="input" name="parent" [(ngModel)]="folder.parentId" [disabled]="!!folder.id"><option [ngValue]="null">Top level</option>@for (f of options()?.folders ?? []; track f.id) { <option [ngValue]="f.id">{{ f.path }}</option> }</select></label>
            <label><span class="label">Keep for (years, optional)</span><input type="number" min="1" class="input" name="retention" [(ngModel)]="folder.retentionYears" /></label>
          </div>
          <label class="flex items-center gap-2"><input type="checkbox" name="restricted" [(ngModel)]="folder.restricted" /> Only certain roles may see this folder</label>
          @if (folder.restricted) {
            <table class="w-full text-left"><thead class="text-slate-500"><tr><th>Role</th><th>May read</th><th>May add and change</th></tr></thead><tbody>
              @for (r of options()?.roles ?? []; track r.id) {
                <tr><td>{{ r.name }}</td><td><input type="checkbox" [attr.aria-label]="r.name + ' may read'" [attr.name]="'read' + r.id" [name]="'read' + r.id" [(ngModel)]="read[r.id]" /></td>
                  <td><input type="checkbox" [attr.aria-label]="r.name + ' may change'" [attr.name]="'write' + r.id" [name]="'write' + r.id" [(ngModel)]="write[r.id]" /></td></tr>
              }
            </tbody></table>
          }
          <div class="flex gap-2"><button class="btn" [disabled]="!folder.name.trim()">{{ folder.id ? 'Save' : 'Add folder' }}</button>@if (folder.id) { <button type="button" class="btn-light" (click)="resetFolder()">Cancel</button> }</div>
        </form>
      </section>

      <section class="card space-y-3">
        <h2 class="text-lg font-bold">Approval routes</h2>
        @for (r of options()?.routes ?? []; track r.id) {
          <div class="flex items-center gap-2 border-t border-slate-100 py-1.5 dark:border-slate-800"><div class="mr-auto"><strong>{{ r.name }}</strong>
            <div class="text-xs text-slate-500">@for (s of r.steps; track $index; let last = $last) { {{ s.action.toLowerCase() }} by {{ s.assignee }}{{ last ? '' : ' → ' }} }</div></div>
            <button class="btn-light !py-1 !text-red-600" (click)="dropRoute(r.id)">Delete</button></div>
        }
        <form class="space-y-2 border-t-2 border-slate-200 pt-3 dark:border-slate-700" (ngSubmit)="saveRoute()">
          <h3 class="font-bold">New route</h3>
          <label class="block"><span class="label">Name</span><input class="input" name="routename" [(ngModel)]="routeName" required maxlength="100" placeholder="Contract approval" /></label>
          @for (s of steps; track s; let i = $index) {
            <div class="flex flex-wrap items-center gap-2"><span>{{ i + 1 }}.</span>
              <select class="input !w-32" [name]="'action' + i" [attr.name]="'action' + i" [(ngModel)]="s.action" aria-label="What"><option value="REVIEW">Review</option><option value="APPROVE">Approve</option><option value="SIGN">Sign</option></select>
              <select class="input !w-52" [name]="'role' + i" [attr.name]="'role' + i" [(ngModel)]="s.roleId" aria-label="Role"><option [ngValue]="null">A person, by email</option>@for (r of options()?.roles ?? []; track r.id) { <option [ngValue]="r.id">Anyone in: {{ r.name }}</option> }</select>
              @if (!s.roleId) { <input class="input !w-56" [name]="'email' + i" [attr.name]="'email' + i" [(ngModel)]="s.email" placeholder="person@company.com" aria-label="Email" /> }
              @if (steps.length > 1) { <button type="button" class="btn-icon" aria-label="Remove step" (click)="steps.splice(i, 1)">×</button> }
            </div>
          }
          <div class="flex gap-2"><button type="button" class="btn-light" (click)="steps.push(step())">+ Step</button><button class="btn" [disabled]="!routeName.trim()">Add route</button></div>
        </form>
      </section>
    </div>
  `,
})
export class DocumentSetup implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly options = signal<Options | null>(null);
  folder = this.emptyFolder();
  read: Record<number, boolean> = {};
  write: Record<number, boolean> = {};
  routeName = '';
  steps = [this.step()];

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  step() {
    return { action: 'APPROVE', roleId: null as number | null, email: '' };
  }

  private emptyFolder() {
    return { id: null as number | null, name: '', parentId: null as number | null, restricted: false, retentionYears: null as number | null };
  }

  private async load(): Promise<void> {
    this.options.set(await firstValueFrom(this.http.get<Options>('/api/documents/options')));
  }

  who(f: Folder): string {
    return (f.access ?? []).map(a => this.options()?.roles.find(r => r.id === a.roleId)?.name).join(', ') || 'administrators only';
  }

  resetFolder(): void {
    this.folder = this.emptyFolder();
    this.read = {};
    this.write = {};
  }

  editFolder(f: Folder): void {
    this.folder = { id: f.id, name: f.name, parentId: f.parentId, restricted: f.restricted, retentionYears: f.retentionYears };
    this.read = Object.fromEntries((f.access ?? []).map(a => [a.roleId, true]));
    this.write = Object.fromEntries((f.access ?? []).filter(a => a.canEdit).map(a => [a.roleId, true]));
  }

  saveFolder(): void {
    void this.run(async () => {
      const access = (this.options()?.roles ?? []).filter(r => this.read[r.id] || this.write[r.id]).map(r => ({ roleId: r.id, canEdit: !!this.write[r.id] }));
      const body = { name: this.folder.name.trim(), parentId: this.folder.parentId, restricted: this.folder.restricted, retentionYears: this.folder.retentionYears, access };
      await firstValueFrom(this.folder.id ? this.http.put(`/api/documents/folders/${this.folder.id}`, body) : this.http.post('/api/documents/folders', body));
      this.toast.success('Folder saved');
      this.resetFolder();
      await this.load();
    });
  }

  saveRoute(): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post('/api/documents/routes', { name: this.routeName.trim(), steps: this.steps.map(s => ({ action: s.action, roleId: s.roleId, email: s.roleId ? null : s.email })) }));
      this.toast.success('Route added');
      this.routeName = '';
      this.steps = [this.step()];
      await this.load();
    });
  }

  dropRoute(id: number): void {
    if (!confirm('Delete this route? Documents already on their way keep their steps.')) return;
    void this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/documents/routes/${id}`));
      await this.load();
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
