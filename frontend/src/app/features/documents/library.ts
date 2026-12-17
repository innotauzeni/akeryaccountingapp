import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

export interface Folder { id: number; parentId: number | null; name: string; path: string; restricted: boolean; retentionYears: number | null; canEdit: boolean; access?: { roleId: number; canEdit: boolean }[] }
export interface Options {
  folders: Folder[]; types: { id: string; name: string }[]; roles: { id: number; name: string }[]; parties: { id: number; name: string }[];
  routes: { id: number; name: string; steps: { action: string; assignee: string }[] }[];
}
interface Item { id: number; ref: string; title: string; docType: string | null; status: string; versionNo: number; checkedOutBy: string | null; folder: string; fileName: string; size: number; updatedAt: string; snippet: string | null }
interface Doc {
  id: number; ref: string; title: string; docType: string | null; tags: string | null; expiryDate: string | null; status: string; versionNo: number; checkedOutBy: string | null; canEdit: boolean;
  versions: { versionNo: number; fileName: string; contentType: string; comment: string | null; uploadedBy: string }[];
  tasks: { id: number; versionNo: number; action: string; status: string; assignee: string; decidedBy: string | null; decidedAt: string | null; comment: string | null; signatureName: string | null; mine: number | boolean }[];
  events: { action: string; detail: string | null; actor: string; at: string }[];
}
interface Overview { tasks: { id: number; action: string; documentId: number; ref: string; title: string; submittedBy: string }[]; counts: { status: string; n: number }[]; expiring: { id: number; ref: string; title: string; expiryDate: string }[] }

const STATUS: Record<string, string> = { DRAFT: 'Draft', IN_REVIEW: 'In review', APPROVED: 'Approved', REJECTED: 'Rejected', ARCHIVED: 'Archived' };

/** The document library: find, upload, read, version and approve. */
@Component({
  imports: [FormsModule, RouterLink, DecimalPipe, DatePipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Documents</h1><p class="text-slate-500">Every file in one place, with its versions, approvals and history</p></div>
      @if (session.can('DMS.ADMIN.VIEW')) { <a class="btn-light" routerLink="/documents/setup">Folders & approval routes</a> }
      @if (session.can('DMS.DOCUMENT.CREATE') && writable().length) { <button class="btn" (click)="startUpload()">+ Upload</button> }</div>

    <div class="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      @for (k of kpis; track k.status) {
        <button class="card cursor-pointer text-left" [class.!border-[var(--primary)]]="status === k.status" (click)="filterStatus(k.status)">
          <div class="text-slate-500">{{ k.label }}</div><div class="text-2xl font-bold">{{ count(k.status) }}</div></button>
      }
      <div class="card !border-amber-300"><div class="text-slate-500">Waiting for you</div><div class="text-2xl font-bold">{{ overview()?.tasks?.length ?? 0 }}</div></div>
    </div>

    @if (overview()?.tasks?.length) {
      <div class="card mb-4 !border-amber-300"><h2 class="mb-1 font-bold">Waiting for you</h2>
        @for (t of overview()!.tasks; track t.id) {
          <button class="flex w-full cursor-pointer flex-wrap gap-2 border-t border-slate-100 py-1.5 text-left hover:bg-slate-50 dark:border-slate-800" (click)="open(t.documentId)">
            <span class="badge badge-amber">{{ t.action === 'SIGN' ? 'Sign' : t.action === 'APPROVE' ? 'Approve' : 'Review' }}</span><strong class="mr-auto">{{ t.ref }} {{ t.title }}</strong><span class="text-slate-500">from {{ t.submittedBy }}</span></button>
        }
      </div>
    }
    @if (overview()?.expiring?.length) {
      <div class="card mb-4"><h2 class="mb-1 font-bold">Expiring within 60 days</h2>
        @for (x of overview()!.expiring; track x.id) { <button class="mr-4 cursor-pointer text-left hover:underline" (click)="open(x.id)">{{ x.ref }} {{ x.title }} <span class="text-red-600">{{ x.expiryDate }}</span></button> }
      </div>
    }

    <div class="grid items-start gap-4 lg:grid-cols-[16rem_1fr]">
      <nav class="card !p-2" aria-label="Folders">
        <button class="block w-full cursor-pointer rounded px-2 py-1.5 text-left" [class.bg-slate-100]="!folderId" (click)="pickFolder(null)">All documents</button>
        @for (f of options()?.folders ?? []; track f.id) {
          <button class="block w-full cursor-pointer truncate rounded px-2 py-1.5 text-left" [class.bg-slate-100]="folderId === f.id" [style.padding-left.rem]="0.5 + depth(f)" (click)="pickFolder(f.id)">{{ f.restricted ? '🔒' : '📁' }} {{ f.name }}</button>
        } @empty { <p class="p-2 text-slate-500">No folders yet. @if (session.can('DMS.ADMIN.EDIT')) { <a class="underline" routerLink="/documents/setup">Create them</a> }</p> }
      </nav>
      <div class="min-w-0">
        <form class="mb-3 flex flex-wrap gap-2" (ngSubmit)="load()">
          <input class="input min-w-60 flex-1" name="q" [(ngModel)]="q" placeholder="Search titles, tags, names and the words inside files" aria-label="Search documents" />
          <select class="input !w-44" name="type" [(ngModel)]="type" (change)="load()" aria-label="Type"><option value="">All types</option>@for (t of options()?.types ?? []; track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select>
          <button class="btn-light">Search</button>
        </form>
        <div class="card overflow-x-auto !p-0">
          <table class="w-full text-left">
            <thead class="text-slate-500"><tr><th class="px-3 py-2">Document</th><th class="px-3 py-2">Folder</th><th class="px-3 py-2">Type</th><th class="px-3 py-2">Status</th><th class="px-3 py-2">Updated</th></tr></thead>
            <tbody>
              @for (d of items(); track d.id) {
                <tr class="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40" (click)="open(d.id)">
                  <td class="px-3 py-2"><div class="font-semibold">{{ d.title }}</div>
                    <div class="text-xs text-slate-500">{{ d.ref }} · v{{ d.versionNo }} · {{ d.fileName }} · {{ d.size / 1024 | number: '1.0-0' }} KB @if (d.checkedOutBy) { · <span class="text-amber-700">checked out by {{ d.checkedOutBy }}</span> }</div>
                    @if (d.snippet) { <div class="mt-1 text-xs text-slate-500 italic">…{{ d.snippet }}…</div> }</td>
                  <td class="px-3 py-2">{{ d.folder }}</td><td class="px-3 py-2">{{ typeName(d.docType) }}</td>
                  <td class="px-3 py-2"><span class="badge" [class.badge-green]="d.status === 'APPROVED'" [class.badge-red]="d.status === 'REJECTED'" [class.badge-amber]="d.status === 'IN_REVIEW'">{{ label(d.status) }}</span></td>
                  <td class="px-3 py-2 whitespace-nowrap">{{ d.updatedAt + 'Z' | date: 'd MMM y' }}</td></tr>
              } @empty { <tr><td colspan="5" class="px-3 py-10 text-center text-slate-400">No documents found</td></tr> }
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-slate-500">{{ total() }} document(s){{ total() > 50 ? ', the latest 50 shown: search to narrow' : '' }}</p>
      </div>
    </div>

    @if (uploading()) {
      <div class="modal-backdrop"><form class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="Upload a document" (ngSubmit)="upload()">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">Upload a document</h2><button type="button" class="modal-close" aria-label="Close" (click)="uploading.set(false)">×</button></div>
        <div class="grid gap-3 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          <label class="block sm:col-span-2"><span class="label">File (PDF, Word, Excel, picture or text)</span><input type="file" class="input" name="file" (change)="picked($event)" required accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.png,.jpg,.jpeg,.gif,.webp" /></label>
          <label class="block sm:col-span-2"><span class="label">Title</span><input class="input" name="title" [(ngModel)]="form.title" required maxlength="200" /></label>
          <label class="block"><span class="label">Folder</span><select class="input" name="folderId" [(ngModel)]="form.folderId" required>@for (f of writable(); track f.id) { <option [ngValue]="f.id">{{ f.path }}</option> }</select></label>
          <label class="block"><span class="label">Type (add more under Document Lists)</span><select class="input" name="docType" [(ngModel)]="form.docType"><option value="">None</option>@for (t of options()?.types ?? []; track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select></label>
          <label class="block"><span class="label">Customer or supplier (optional)</span><select class="input" name="partyId" [(ngModel)]="form.partyId"><option [ngValue]="null">None</option>@for (p of options()?.parties ?? []; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
          <label class="block"><span class="label">Expiry or review date (optional)</span><input type="date" class="input" name="expiryDate" [(ngModel)]="form.expiryDate" /></label>
          <label class="block sm:col-span-2"><span class="label">Tags (words to find it by)</span><input class="input" name="tags" [(ngModel)]="form.tags" maxlength="300" /></label>
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5"><button type="button" class="btn-light" (click)="uploading.set(false)">Cancel</button><button class="btn" [disabled]="!file || !form.title.trim() || !form.folderId || busy()">{{ busy() ? 'Uploading…' : 'Upload' }}</button></div>
      </form></div>
    }

    @if (doc(); as d) {
      <div class="modal-backdrop"><div class="modal max-w-4xl" role="dialog" aria-modal="true" [attr.aria-label]="d.title">
        <div class="modal-head"><div class="mr-auto"><h2 class="text-xl font-bold">{{ d.title }}</h2><p class="text-slate-500">{{ d.ref }} · version {{ d.versionNo }} · {{ typeName(d.docType) }}</p></div>
          <span class="badge" [class.badge-green]="d.status === 'APPROVED'" [class.badge-red]="d.status === 'REJECTED'" [class.badge-amber]="d.status === 'IN_REVIEW'">{{ label(d.status) }}</span>
          <button class="modal-close" aria-label="Close" (click)="close()">×</button></div>
        <div class="space-y-4 overflow-y-auto px-6 py-5">
          <div class="flex flex-wrap gap-2">
            <button class="btn-light" (click)="download(d.versionNo)">Download</button>
            @if (canPreview(d)) { <button class="btn-light" (click)="preview(d)">{{ previewUrl() ? 'Hide preview' : 'Preview' }}</button> }
            @if (d.canEdit && d.status !== 'ARCHIVED') {
              @if (d.checkedOutBy) { <button class="btn-light" (click)="act('release', 'Released')">Release (checked out by {{ d.checkedOutBy }})</button> }
              @else { <button class="btn-light" (click)="act('checkout', 'Checked out to you')">Check out</button> }
              @if (d.status !== 'IN_REVIEW') {
                <label class="btn-light cursor-pointer">New version<input type="file" class="sr-only" aria-label="Upload a new version" (change)="newVersion($event)" /></label>
                <select class="input !w-60" aria-label="Approval route" [(ngModel)]="routeId" name="routeId"><option [ngValue]="null">Send for approval…</option>@for (r of options()?.routes ?? []; track r.id) { <option [ngValue]="r.id">{{ r.name }}</option> }</select>
                @if (routeId) { <button class="btn" (click)="submit()">Send</button> }
              }
              <button class="btn-light" (click)="act('archive', 'Archived')">Archive</button>
            }
            @if (session.can('DMS.DOCUMENT.DELETE') && d.canEdit) { <button class="btn-light !text-red-600" (click)="remove()">Delete</button> }
          </div>
          @if (previewUrl(); as u) { <iframe [src]="u" class="h-96 w-full rounded border border-slate-200" title="Preview"></iframe> }
          @if (myTask(d); as t) {
            <form class="card !border-amber-300 space-y-2" (ngSubmit)="decide(t.id, true)">
              <h3 class="font-bold">{{ t.action === 'SIGN' ? 'Your signature is asked for' : t.action === 'APPROVE' ? 'Your approval is asked for' : 'Please review' }}</h3>
              <label class="block"><span class="label">Comment (needed to reject)</span><input class="input" name="comment" [(ngModel)]="comment" maxlength="300" /></label>
              @if (t.action === 'SIGN') {
                <div class="grid gap-2 sm:grid-cols-2"><label class="block"><span class="label">Your full name, as signature</span><input class="input" name="signature" [(ngModel)]="signature" maxlength="150" /></label>
                  <label class="block"><span class="label">Your password</span><input type="password" class="input" name="signpassword" [(ngModel)]="password" autocomplete="current-password" /></label></div>
              }
              <div class="flex gap-2"><button class="btn">{{ t.action === 'SIGN' ? 'Sign' : t.action === 'APPROVE' ? 'Approve' : 'Mark reviewed' }}</button><button type="button" class="btn-light !text-red-600" (click)="decide(t.id, false)">Reject</button></div>
            </form>
          }
          @if (d.tags) { <p><span class="text-slate-500">Tags:</span> {{ d.tags }}</p> }
          @if (d.expiryDate) { <p><span class="text-slate-500">Expires or due for review:</span> {{ d.expiryDate }}</p> }
          @if (d.tasks.length) {
            <section><h3 class="mb-1 font-bold">Review, approval and signature</h3>
              @for (t of d.tasks; track t.id) {
                <div class="border-t border-slate-100 py-1.5 dark:border-slate-800">v{{ t.versionNo }} · <strong>{{ t.action.toLowerCase() }}</strong> by {{ t.assignee }} ·
                  <span [class.text-emerald-700]="t.status === 'DONE'" [class.text-red-600]="t.status === 'REJECTED'">{{ t.status.toLowerCase() }}</span>
                  @if (t.decidedBy) { <span class="text-slate-500"> by {{ t.decidedBy }} on {{ t.decidedAt + 'Z' | date: 'd MMM y, HH:mm' }}</span> }
                  @if (t.signatureName) { <span class="ml-1 italic">✍ {{ t.signatureName }}</span> } @if (t.comment) { <span class="text-slate-500"> “{{ t.comment }}”</span> }</div>
              }
            </section>
          }
          <section><h3 class="mb-1 font-bold">Versions</h3>
            @for (v of d.versions; track v.versionNo) {
              <div class="flex flex-wrap items-center gap-2 border-t border-slate-100 py-1.5 dark:border-slate-800"><strong>v{{ v.versionNo }}</strong><span class="mr-auto">{{ v.fileName }} <span class="text-slate-500">· {{ v.comment }} · {{ v.uploadedBy }}</span></span>
                <button class="btn-light !py-1" (click)="download(v.versionNo)">Download</button></div>
            }
          </section>
          <section><h3 class="mb-1 font-bold">History</h3>
            @for (e of d.events; track $index) { <div class="border-t border-slate-100 py-1 text-xs dark:border-slate-800">{{ e.at + 'Z' | date: 'd MMM y, HH:mm' }} · <strong>{{ e.action.toLowerCase().replace('_', ' ') }}</strong> · {{ e.actor }}@if (e.detail) { · {{ e.detail }} }</div> }
          </section>
        </div>
      </div></div>
    }
  `,
})
export class Library implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(Session);
  readonly options = signal<Options | null>(null);
  readonly overview = signal<Overview | null>(null);
  readonly items = signal<Item[]>([]);
  readonly total = signal(0);
  readonly doc = signal<Doc | null>(null);
  readonly uploading = signal(false);
  readonly busy = signal(false);
  readonly previewUrl = signal<SafeResourceUrl | null>(null);
  private rawPreview = '';
  readonly kpis = [{ status: 'DRAFT', label: 'Drafts' }, { status: 'IN_REVIEW', label: 'In review' }, { status: 'APPROVED', label: 'Approved' }, { status: 'REJECTED', label: 'Rejected' }];
  q = '';
  type = '';
  status = '';
  folderId: number | null = null;
  routeId: number | null = null;
  comment = '';
  signature = '';
  password = '';
  file: File | null = null;
  form = this.blank();

  ngOnInit(): void {
    void this.run(async () => {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/documents/options')));
      await this.load();
      const wanted = this.route.snapshot.queryParamMap.get('open');
      if (wanted) await this.open(+wanted);
    });
  }

  private blank() {
    return { title: '', folderId: null as number | null, docType: '', tags: '', partyId: null as number | null, expiryDate: '' };
  }

  writable(): Folder[] {
    return (this.options()?.folders ?? []).filter(f => f.canEdit);
  }

  depth(f: Folder): number {
    return f.path.split(' / ').length - 1;
  }

  label(s: string): string {
    return STATUS[s] ?? s;
  }

  typeName(code: string | null): string {
    return this.options()?.types.find(t => t.id === code)?.name ?? code ?? '';
  }

  count(status: string): number {
    return this.overview()?.counts.find(c => c.status === status)?.n ?? 0;
  }

  filterStatus(status: string): void {
    this.status = this.status === status ? '' : status;
    void this.load();
  }

  pickFolder(id: number | null): void {
    this.folderId = id;
    void this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      const params: Record<string, string> = { q: this.q, type: this.type, status: this.status };
      if (this.folderId) params['folderId'] = String(this.folderId);
      const [list, overview] = await Promise.all([
        firstValueFrom(this.http.get<{ total: number; items: Item[] }>('/api/documents', { params })),
        firstValueFrom(this.http.get<Overview>('/api/documents/overview')),
      ]);
      this.items.set(list.items);
      this.total.set(list.total);
      this.overview.set(overview);
    });
  }

  startUpload(): void {
    this.form = this.blank();
    this.form.folderId = this.writable().find(f => f.id === this.folderId)?.id ?? null;
    this.file = null;
    this.uploading.set(true);
  }

  picked(e: Event): void {
    this.file = (e.target as HTMLInputElement).files?.[0] ?? null;
    if (this.file && !this.form.title) this.form.title = this.file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  }

  async upload(): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      const data = new FormData();
      data.set('file', this.file!);
      for (const [k, v] of Object.entries(this.form)) if (v !== null && v !== '') data.set(k, String(v));
      const made = await firstValueFrom(this.http.post<{ id: number; ref: string }>('/api/documents', data));
      this.toast.success(`${made.ref} uploaded`);
      this.uploading.set(false);
      await this.load();
    });
    this.busy.set(false);
  }

  async open(id: number): Promise<void> {
    await this.run(async () => {
      this.hidePreview();
      this.routeId = null;
      this.comment = this.signature = this.password = '';
      this.doc.set(await firstValueFrom(this.http.get<Doc>(`/api/documents/${id}`)));
    });
  }

  close(): void {
    this.hidePreview();
    this.doc.set(null);
    void this.load();
  }

  myTask(d: Doc) {
    return d.tasks.find(t => !!t.mine);
  }

  canPreview(d: Doc): boolean {
    return /pdf|^image\//.test(d.versions[0]?.contentType ?? '');
  }

  private hidePreview(): void {
    if (this.rawPreview) URL.revokeObjectURL(this.rawPreview);
    this.rawPreview = '';
    this.previewUrl.set(null);
  }

  async preview(d: Doc): Promise<void> {
    if (this.previewUrl()) return this.hidePreview();
    await this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/documents/${d.id}/download`, { responseType: 'blob' }));
      // only PDFs and pictures are shown, with the type the server recognised from the file itself
      this.rawPreview = URL.createObjectURL(new Blob([blob], { type: d.versions[0].contentType }));
      this.previewUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.rawPreview));
    });
  }

  async download(version: number): Promise<void> {
    const d = this.doc()!;
    await this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/documents/${d.id}/download`, { params: { version }, responseType: 'blob' }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = d.versions.find(v => v.versionNo === version)!.fileName;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }

  private async change(work: () => Promise<unknown>, done: string): Promise<void> {
    const id = this.doc()!.id;
    await this.run(async () => {
      await work();
      this.toast.success(done);
      await this.open(id);
      await this.load();
    });
  }

  act(what: 'checkout' | 'release' | 'archive', done: string): Promise<void> {
    return this.change(() => firstValueFrom(this.http.post(`/api/documents/${this.doc()!.id}/${what}`, {})), done);
  }

  newVersion(e: Event): void {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const comment = prompt('What changed in this version?', '');
    if (comment === null) return;
    const data = new FormData();
    data.set('file', file);
    data.set('comment', comment);
    void this.change(() => firstValueFrom(this.http.post(`/api/documents/${this.doc()!.id}/versions`, data)), 'New version saved');
  }

  submit(): Promise<void> {
    return this.change(() => firstValueFrom(this.http.post(`/api/documents/${this.doc()!.id}/submit`, { routeId: this.routeId })), 'Sent');
  }

  decide(task: number, approve: boolean): Promise<void> {
    return this.change(() => firstValueFrom(this.http.post(`/api/documents/tasks/${task}/decide`,
      { approve, comment: this.comment, signatureName: this.signature, password: this.password })), approve ? 'Recorded' : 'Rejected');
  }

  async remove(): Promise<void> {
    if (!confirm('Delete this document? Its history is kept.')) return;
    await this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/documents/${this.doc()!.id}`));
      this.close();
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
