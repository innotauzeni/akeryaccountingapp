import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Block, block, BLOCK_NAMES, BlockType, DOCUMENT_TYPES, PRESETS, SAMPLE, Template } from '../../shared/templates/model';
import { TemplateView } from '../../shared/templates/render';
import { Toast } from '../../shared/toast';

interface Saved { id: number; name: string; documentType: string; isDefault: boolean; spec: Template }
interface Ai { available: boolean; owner: boolean; model?: string; enabled?: boolean; hasKey?: boolean }
interface Attachment { name: string; mediaType: string; data: string }

const copy = <T>(value: T): T => structuredClone(value);

/** List of print designs, and the designer itself. */
@Component({
  imports: [FormsModule, Icon, TemplateView],
  template: `
    @if (!editing()) {
      <div class="page-head">
        <div class="mr-auto">
          <h1 class="text-2xl font-bold">Document designer</h1>
          <p class="text-slate-500">Design invoices, proformas, quotations and every other printed document. A default design is used wherever that document prints.</p>
        </div>
        @if (can('CREATE')) { <label class="btn-light cursor-pointer"><app-icon name="download" class="rotate-180" /> Import a design<input type="file" class="sr-only" accept=".json,.pdf,.png,.jpg,.jpeg,.webp,.html,.htm,.xml,.rdl,.rdlc,.txt" (change)="importFile($event)" /></label> }
      </div>

      @if (templates().length) {
        <h2 class="mb-2 font-bold">Your designs</h2>
        <div class="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          @for (t of templates(); track t.id) {
            <div class="card flex items-center gap-3">
              <div class="mr-auto min-w-0">
                <div class="truncate font-bold">{{ t.name }}</div>
                <div class="text-xs text-slate-500">{{ typeName(t.documentType) }} @if (t.isDefault) { <span class="badge badge-green">Default</span> }</div>
              </div>
              <button class="action" title="Open" aria-label="Open" (click)="open(t)"><app-icon name="pencil" /></button>
              @if (can('CREATE')) { <button class="action" title="Make a copy" aria-label="Copy" (click)="duplicate(t)"><app-icon name="copy" /></button> }
              @if (can('DELETE')) { <button class="action !text-red-600" title="Delete" aria-label="Delete" (click)="remove(t)"><app-icon name="trash" /></button> }
            </div>
          }
        </div>
      }

      @if (can('CREATE')) {
        <h2 class="mb-2 font-bold">Start from a style</h2>
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          @for (p of presets; track p.name) {
            <button class="card cursor-pointer !p-0 text-left transition hover:shadow-lg" (click)="start(p.template, p.name)">
              <div class="pointer-events-none h-64 overflow-hidden rounded-t-xl bg-slate-100 p-2 dark:bg-slate-800">
                <div class="w-[760px] origin-top-left scale-[0.34]"><app-template-view [template]="p.template" [data]="sample" /></div>
              </div>
              <div class="px-3 py-2 font-semibold">{{ p.name }}</div>
            </button>
          }
        </div>
      }

      @if (ai()?.owner) {
        <form class="section mt-6 max-w-2xl" (ngSubmit)="saveAi()">
          <h2>AI designer (system owner)</h2>
          <p class="mb-3 text-slate-500">Uses your Claude API key from platform.claude.com. It is stored encrypted and every organisation's designs are billed to it.</p>
          <div class="grid gap-3 sm:grid-cols-2">
            <label><span class="label">API key {{ ai()!.hasKey ? '(saved; leave empty to keep)' : '' }}</span><input type="password" class="input" name="apiKey" [(ngModel)]="aiForm.apiKey" autocomplete="off" /></label>
            <label><span class="label">Model</span><input class="input" name="model" [(ngModel)]="aiForm.model" required /></label>
            <label class="flex items-center gap-2"><input type="checkbox" name="enabled" [(ngModel)]="aiForm.enabled" /> AI designer switched on</label>
            <div class="text-right"><button class="btn">Save</button></div>
          </div>
        </form>
      }
    } @else {
      <div class="card mb-3 flex flex-wrap items-end gap-3">
        <button class="btn-light" (click)="back()">← Designs</button>
        <label class="min-w-48 flex-1"><span class="label">Name</span><input class="input" name="name" [(ngModel)]="name" maxlength="80" /></label>
        <label><span class="label">Used for</span><select class="input !w-auto" name="documentType" [(ngModel)]="documentType">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1] }}</option> }</select></label>
        <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-700"><input type="checkbox" name="isDefault" [(ngModel)]="isDefault" /> Default</label>
        <button class="btn-light" (click)="exportFile()"><app-icon name="download" /> Export</button>
        @if (can(id ? 'EDIT' : 'CREATE')) { <button class="btn" [disabled]="busy()" (click)="save()">Save design</button> }
      </div>

      <div class="card mb-3">
        <div class="flex flex-wrap items-center gap-2">
          <strong>✨ AI designer</strong>
          <input class="input min-w-60 flex-1" name="prompt" [(ngModel)]="prompt" maxlength="2000" [disabled]="!ai()?.available"
            [placeholder]="ai()?.available ? 'Describe it: “dark green header, logo right, striped lines, thank-you note”' : 'The system owner has not set up AI yet'" aria-label="Describe the design" (keydown.enter)="generate()" />
          <label class="btn-light cursor-pointer" [class.opacity-40]="!ai()?.available">Copy from an invoice…<input type="file" class="sr-only" [disabled]="!ai()?.available" accept=".pdf,.png,.jpg,.jpeg,.webp,.html,.htm,.xml,.rdl,.rdlc" (change)="attach($event)" /></label>
          <button class="btn" [disabled]="!ai()?.available || busy() || (!prompt.trim() && !file)" (click)="generate()">{{ busy() ? 'Designing…' : 'Generate' }}</button>
          @if (previous) { <button class="btn-light" (click)="undo()">Undo</button> }
        </div>
        @if (file) { <p class="mt-1 text-xs text-slate-500">Will copy the look of {{ file.name }} <button class="cursor-pointer underline" (click)="file = null">remove</button></p> }
      </div>

      <div class="grid items-start gap-3 xl:grid-cols-[15rem_1fr_17rem]">
        <div class="card !p-2">
          <div class="mb-2 px-1 font-bold">Blocks <span class="text-xs font-normal text-slate-400">drag to reorder</span></div>
          @for (b of design.blocks; track $index; let i = $index) {
            <div class="flex cursor-grab items-center gap-1 rounded-lg px-2 py-1" draggable="true" (dragstart)="dragging = i" (dragover)="$event.preventDefault()" (drop)="drop(i)"
              [class.bg-amber-100]="selected() === i" [class.dark:bg-slate-800]="selected() === i" (click)="selected.set(i)">
              <span class="mr-auto truncate">{{ names[b.type] }}</span>
              <button class="btn-icon !p-1" aria-label="Move up" (click)="move(i, i - 1); $event.stopPropagation()">↑</button>
              <button class="btn-icon !p-1" aria-label="Move down" (click)="move(i, i + 1); $event.stopPropagation()">↓</button>
              <button class="btn-icon !p-1 !text-red-600" aria-label="Remove block" (click)="drop_(i); $event.stopPropagation()">×</button>
            </div>
          }
          <select class="input mt-2" aria-label="Add a block" [ngModel]="''" (ngModelChange)="add($event)">
            <option value="">+ Add a block…</option>
            @for (t of blockTypes; track t) { <option [value]="t">{{ names[t] }}</option> }
          </select>
        </div>

        <div class="overflow-auto rounded-xl bg-slate-200 p-4 dark:bg-slate-800">
          <app-template-view [template]="design" [data]="sample" [selectable]="true" [selected]="selected()" (picked)="selected.set($event)" />
        </div>

        <div class="card space-y-3">
          @if (current(); as b) {
            <div class="font-bold">{{ names[b.type] }}</div>
            <label class="block"><span class="label">Width</span><select class="input" [ngModel]="b.width" (ngModelChange)="set('width', $event)">
              <option value="full">Full</option><option value="two-thirds">Two thirds</option><option value="half">Half</option><option value="third">Third</option></select></label>
            <label class="block"><span class="label">Alignment</span><select class="input" [ngModel]="b.align" (ngModelChange)="set('align', $event)"><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></select></label>
            <label class="block"><span class="label">Text size (0 = page size)</span><input type="number" min="0" max="48" class="input" [ngModel]="b.fontSize" (ngModelChange)="set('fontSize', $event || 0)" /></label>
            <label class="flex items-center gap-2"><input type="checkbox" [ngModel]="b.bold" (ngModelChange)="set('bold', $event)" /> Bold</label>
            @for (c of colours; track c[0]) {
              <div class="flex items-center gap-2"><span class="mr-auto">{{ c[1] }}</span>
                <input type="color" class="h-8 w-12 cursor-pointer" [attr.aria-label]="c[1]" [ngModel]="b[c[0]] || (c[0] === 'color' ? '#0f172a' : '#ffffff')" (ngModelChange)="set(c[0], $event)" />
                <button class="text-xs text-slate-400 underline" (click)="set(c[0], '')">none</button></div>
            }
            <label class="block"><span class="label">Border</span><select class="input" [ngModel]="b.border" (ngModelChange)="set('border', $event)">
              <option value="none">None</option><option value="top">Top</option><option value="bottom">Bottom</option><option value="left">Accent on left</option><option value="box">Box</option></select></label>
            @if (b.type === 'items') {
              <label class="block"><span class="label">Table style</span><select class="input" [ngModel]="b.tableStyle" (ngModelChange)="set('tableStyle', $event)"><option value="lines">Lines</option><option value="striped">Striped</option><option value="grid">Grid</option><option value="plain">Plain</option></select></label>
            }
            @if (b.type === 'text' || b.type === 'footer') {
              <label class="block"><span class="label">Text</span><textarea class="input" rows="4" maxlength="2000" [ngModel]="b.text" (ngModelChange)="set('text', $event)"></textarea></label>
              <div class="flex flex-wrap gap-1">@for (p of placeholders; track p) { <button class="badge cursor-pointer" (click)="set('text', b.text + p)">{{ p }}</button> }</div>
            }
            @if (['logo', 'image', 'line', 'spacer'].includes(b.type)) {
              <label class="block"><span class="label">Height (px)</span><input type="number" min="0" max="400" class="input" [ngModel]="b.height" (ngModelChange)="set('height', $event || 0)" /></label>
            }
            @if (b.type === 'image') { <label class="btn-light w-full cursor-pointer">Choose picture<input type="file" class="sr-only" accept="image/png,image/jpeg,image/webp" (change)="picture($event)" /></label> }
          } @else { <p class="text-slate-400">Click a block on the page to change it.</p> }
          <hr class="border-slate-200 dark:border-slate-700" />
          <div class="font-bold">Page</div>
          <label class="block"><span class="label">Paper</span><select class="input" [ngModel]="design.page.size" (ngModelChange)="setPage('size', $event)"><option value="A4">A4</option><option value="letter">Letter</option><option value="receipt">80mm receipt</option></select></label>
          <label class="block"><span class="label">Font</span><select class="input" [ngModel]="design.page.font" (ngModelChange)="setPage('font', $event)"><option value="sans">Modern</option><option value="serif">Serif</option><option value="mono">Typewriter</option></select></label>
          <div class="grid grid-cols-2 gap-2">
            <label><span class="label">Text size</span><input type="number" min="8" max="18" class="input" [ngModel]="design.page.fontSize" (ngModelChange)="setPage('fontSize', $event || 12)" /></label>
            <label><span class="label">Margin (mm)</span><input type="number" min="0" max="25" class="input" [ngModel]="design.page.margin" (ngModelChange)="setPage('margin', $event)" /></label>
          </div>
          <div class="flex items-center justify-between"><span>Accent colour</span><input type="color" class="h-8 w-12 cursor-pointer" aria-label="Accent colour" [ngModel]="design.page.color" (ngModelChange)="setPage('color', $event)" /></div>
        </div>
      </div>
    }
  `,
})
export class Designer implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly presets = PRESETS;
  readonly sample = SAMPLE;
  readonly types = DOCUMENT_TYPES;
  readonly names = BLOCK_NAMES;
  readonly blockTypes = Object.keys(BLOCK_NAMES) as BlockType[];
  readonly colours: ['color' | 'background', string][] = [['color', 'Text colour'], ['background', 'Background']];
  readonly placeholders = ['{{company.name}}', '{{company.phone}}', '{{company.email}}', '{{document.number}}', '{{party.name}}', '{{total}}'];
  readonly templates = signal<Saved[]>([]);
  readonly ai = signal<Ai | null>(null);
  readonly editing = signal(false);
  readonly selected = signal<number | null>(null);
  readonly busy = signal(false);

  design: Template = copy(PRESETS[0].template);
  id: number | null = null;
  name = '';
  documentType = '*';
  isDefault = false;
  prompt = '';
  file: Attachment | null = null;
  previous: Template | null = null;
  dragging = 0;
  aiForm = { apiKey: '', model: 'claude-opus-5-5', enabled: true };

  async ngOnInit(): Promise<void> {
    await this.load();
    await this.run(async () => {
      const ai = await firstValueFrom(this.http.get<Ai>('/api/document-templates/ai'));
      this.ai.set(ai);
      if (ai.owner) this.aiForm = { apiKey: '', model: ai.model!, enabled: ai.enabled! };
    });
  }

  can(action: string): boolean {
    return this.session.can(`SET.TEMPLATE.${action}`);
  }

  typeName(type: string): string {
    return this.types.find(t => t[0] === type)?.[1] ?? type;
  }

  private load(): Promise<void> {
    return this.run(async () => this.templates.set(await firstValueFrom(this.http.get<Saved[]>('/api/document-templates'))));
  }

  start(template: Template, name: string): void {
    this.id = null;
    this.name = this.unique(name);
    this.documentType = '*';
    this.isDefault = false;
    this.show(template);
  }

  open(t: Saved): void {
    this.id = t.id;
    this.name = t.name;
    this.documentType = t.documentType;
    this.isDefault = t.isDefault;
    this.show(t.spec);
  }

  duplicate(t: Saved): void {
    this.start(t.spec, `${t.name} copy`);
    this.documentType = t.documentType;
  }

  private show(template: Template): void {
    this.design = copy(template);
    this.previous = null;
    this.file = null;
    this.prompt = '';
    this.selected.set(null);
    this.editing.set(true);
  }

  private unique(name: string): string {
    let next = name.slice(0, 74);
    for (let n = 2; this.templates().some(t => t.name === next); n++) next = `${name.slice(0, 74)} ${n}`;
    return next;
  }

  back(): void {
    this.editing.set(false);
  }

  current(): Block | null {
    const i = this.selected();
    return i === null ? null : this.design.blocks[i] ?? null;
  }

  /** A new object each time, so the preview redraws. */
  private change(blocks: Block[], page = this.design.page): void {
    this.design = { page, blocks };
  }

  set(key: keyof Block, value: unknown): void {
    const i = this.selected();
    this.change(this.design.blocks.map((b, n) => n === i ? { ...b, [key]: value } : b));
  }

  setPage(key: keyof Template['page'], value: unknown): void {
    this.change(this.design.blocks, { ...this.design.page, [key]: value });
  }

  add(type: BlockType): void {
    if (!type) return;
    const at = this.selected() === null ? this.design.blocks.length : this.selected()! + 1;
    this.change([...this.design.blocks.slice(0, at), block(type, type === 'text' ? { text: 'Thank you, {{party.name}}.' } : {}), ...this.design.blocks.slice(at)]);
    this.selected.set(at);
  }

  drop_(i: number): void {
    this.change(this.design.blocks.filter((_, n) => n !== i));
    this.selected.set(null);
  }

  move(from: number, to: number): void {
    if (to < 0 || to >= this.design.blocks.length) return;
    const blocks = [...this.design.blocks];
    blocks.splice(to, 0, ...blocks.splice(from, 1));
    this.change(blocks);
    this.selected.set(to);
  }

  drop(on: number): void {
    this.move(this.dragging, on);
  }

  async save(): Promise<void> {
    if (!this.name.trim()) {
      this.toast.error('Give the design a name');
      return;
    }
    this.busy.set(true);
    await this.run(async () => {
      const body = { name: this.name, documentType: this.documentType, isDefault: this.isDefault, spec: this.design };
      if (this.id) await firstValueFrom(this.http.put(`/api/document-templates/${this.id}`, body));
      else this.id = (await firstValueFrom(this.http.post<{ id: number }>('/api/document-templates', body))).id;
      this.toast.success(this.isDefault ? `Saved. ${this.typeName(this.documentType)} now print with this design` : 'Saved');
      await this.load();
    });
    this.busy.set(false);
  }

  async remove(t: Saved): Promise<void> {
    if (!confirm(`Delete the design "${t.name}"?`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/document-templates/${t.id}`));
      await this.load();
    });
  }

  async generate(): Promise<void> {
    if (this.busy() || (!this.prompt.trim() && !this.file)) return;
    this.busy.set(true);
    await this.run(async () => {
      const before = this.design;
      const { spec } = await firstValueFrom(this.http.post<{ spec: Template }>('/api/document-templates/generate', {
        prompt: this.prompt, documentType: this.documentType, file: this.file,
        current: this.file ? null : { page: before.page, blocks: before.blocks.map(({ src, ...rest }) => rest) },
      }));
      if (!spec.blocks.length) throw new Error('The AI sent an empty design. Please try again');
      // Pictures already placed are put back.
      const pictures = before.blocks.filter(b => b.type === 'image' && b.src);
      this.previous = before;
      this.design = { page: spec.page, blocks: [...pictures, ...spec.blocks] };
      this.selected.set(null);
      this.file = null;
      this.toast.success('Here it is. Change anything, then save');
    });
    this.busy.set(false);
  }

  undo(): void {
    if (this.previous) this.design = this.previous;
    this.previous = null;
  }

  async attach(event: Event): Promise<void> {
    const file = this.picked(event);
    if (file) this.file = await this.encode(file);
  }

  async picture(event: Event): Promise<void> {
    const file = this.picked(event);
    if (!file) return;
    if (file.size > 500 * 1024) {
      this.toast.error('The picture must be 500 KB or smaller');
      return;
    }
    const { mediaType, data } = await this.encode(file);
    this.set('src', `data:${mediaType};base64,${data}`);
  }

  /** Our own exported file opens directly; anything from another system is copied by the AI. */
  async importFile(event: Event): Promise<void> {
    const file = this.picked(event);
    if (!file) return;
    if (/\.json$/i.test(file.name)) {
      await this.run(async () => {
        const found = JSON.parse(await file.text());
        const spec: Template = found.spec ?? found;
        if (!spec?.page || !Array.isArray(spec.blocks)) throw new Error('That is not a design exported from this system');
        this.start({ page: { ...PRESETS[0].template.page, ...spec.page }, blocks: spec.blocks.filter(b => b.type in BLOCK_NAMES).map(b => block(b.type, b)) }, found.name ?? 'Imported');
        this.documentType = this.types.some(t => t[0] === found.documentType) ? found.documentType : '*';
      });
      return;
    }
    if (!this.ai()?.available) {
      this.toast.error('Copying a design from another system needs the AI designer, which is not set up yet');
      return;
    }
    const attachment = await this.encode(file);
    this.start(PRESETS[0].template, file.name.replace(/\.[^.]+$/, ''));
    this.file = attachment;
    await this.generate();
  }

  exportFile(): void {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify({ name: this.name, documentType: this.documentType, spec: this.design }, null, 2)], { type: 'application/json' }));
    link.download = `${this.name || 'design'}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  saveAi(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put('/api/document-templates/ai', this.aiForm));
      this.ai.set(await firstValueFrom(this.http.get<Ai>('/api/document-templates/ai')));
      this.aiForm.apiKey = '';
      this.toast.success('Saved');
    });
  }

  private picked(event: Event): File | null {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (file && file.size > 5 * 1024 * 1024) {
      this.toast.error('The file must be 5 MB or smaller');
      return null;
    }
    return file;
  }

  private encode(file: File): Promise<Attachment> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve({ name: file.name.slice(0, 200), mediaType: file.type || 'text/plain', data: String(reader.result).split(',')[1] });
      reader.readAsDataURL(file);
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
