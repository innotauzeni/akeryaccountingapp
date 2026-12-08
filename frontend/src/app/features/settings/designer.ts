import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { DOCUMENT_TYPES, Element, element, ElementType, PAGE_SIZES, PRESETS, SAMPLE, Template, TOOLS, VALUES } from '../../shared/templates/model';
import { TemplateView } from '../../shared/templates/render';
import { Toast } from '../../shared/toast';
import { Cropper } from './cropper';

interface Saved { id: number; name: string; documentType: string; isDefault: boolean; shared: boolean; spec: Template }
interface Ai { available: boolean; owner: boolean; model?: string; enabled?: boolean; hasKey?: boolean }
interface Attachment { name: string; mediaType: string; data: string }
interface Drag { x: number; y: number; start: Element; before: Template; handle: string; moved: boolean }

const copy = <T>(value: T): T => structuredClone(value);
const PX = 96 / 25.4;
const usable = (t: Template | undefined): t is Template => !!t?.page && Array.isArray(t.elements);

/** List of print designs, and a free-form designer for them. */
@Component({
  imports: [FormsModule, Icon, TemplateView, Cropper],
  host: { '(document:keydown)': 'key($event)', '(document:pointermove)': 'drag($event)', '(document:pointerup)': 'release()' },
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
                <div class="text-xs text-slate-500">{{ typeName(t.documentType) }} @if (t.isDefault) { <span class="badge badge-green">Default</span> @if (t.shared) { <span class="badge badge-amber">{{ everywhere() }}</span> } }</div>
              </div>
              <button class="action" title="Open" aria-label="Open" (click)="open(t)"><app-icon name="pencil" /></button>
              @if (can('CREATE')) { <button class="action" title="Make a copy" aria-label="Copy" (click)="duplicateDesign(t)"><app-icon name="copy" /></button> }
              @if (can('DELETE')) { <button class="action !text-red-600" title="Delete" aria-label="Delete" (click)="remove(t)"><app-icon name="trash" /></button> }
            </div>
          }
        </div>
      }

      @if (can('CREATE')) {
        <h2 class="mb-2 font-bold">Start from a style</h2>
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          @for (p of presets; track p.name) {
            <button class="card cursor-pointer !p-0 text-left transition hover:shadow-lg" (click)="start(p.template, p.name)">
              <div class="pointer-events-none flex h-64 justify-center overflow-hidden rounded-t-xl bg-slate-100 p-2 dark:bg-slate-800">
                <div [style.zoom]="p.template.page.size === 'receipt' ? 0.6 : 0.27"><app-template-view [template]="p.template" [data]="sample" [design]="true" /></div>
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
      <div class="dark fixed inset-0 z-30 flex flex-col bg-slate-950 text-slate-200 print:hidden">
        <header class="flex flex-wrap items-center gap-2 border-b border-slate-800 px-3 py-2">
          <button class="btn-light" aria-label="Back to designs" title="Back to designs" (click)="back()">←</button>
          <input class="input !w-56" name="name" [(ngModel)]="name" maxlength="80" aria-label="Name" />
          <select class="input !w-auto" name="documentType" [(ngModel)]="documentType" aria-label="Used for">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1] }}</option> }</select>
          <label class="flex cursor-pointer items-center gap-2 px-1"><input type="checkbox" name="isDefault" [(ngModel)]="isDefault" /> Default</label>
          <label class="flex cursor-pointer items-center gap-2 px-1" title="Also used where a company has no default of its own"><input type="checkbox" name="shared" [(ngModel)]="shared" /> {{ everywhere() }}</label>
          <span class="mr-auto"></span>
          <button class="btn-light" title="Undo (Ctrl+Z)" aria-label="Undo" [disabled]="!past.length" (click)="undo()">↶</button>
          <button class="btn-light" title="Redo (Ctrl+Y)" aria-label="Redo" [disabled]="!future.length" (click)="redo()">↷</button>
          <button class="btn-light" aria-label="Zoom out" (click)="scale(-0.1)">−</button><span class="w-12 text-center">{{ percent() }}%</span><button class="btn-light" aria-label="Zoom in" (click)="scale(0.1)">+</button>
          <select class="input !w-auto" aria-label="Grid" [(ngModel)]="grid"><option [ngValue]="0">No grid</option><option [ngValue]="1">Grid 1 mm</option><option [ngValue]="2">Grid 2 mm</option><option [ngValue]="5">Grid 5 mm</option></select>
          <button class="btn-light" (click)="previewing.set(!previewing())"><app-icon name="eye" /> {{ previewing() ? 'Edit' : 'Preview' }}</button>
          <button class="btn-light" (click)="exportFile()"><app-icon name="download" /> Export</button>
          @if (can(id ? 'EDIT' : 'CREATE')) { <button class="btn" [disabled]="busy()" (click)="save()">✓ Save</button> }
        </header>

        <div class="flex flex-wrap items-center gap-2 border-b border-slate-800 px-3 py-1.5">
          <strong>✨ AI designer</strong>
          <input class="input min-w-60 flex-1 !py-1" name="prompt" [(ngModel)]="prompt" maxlength="2000" [disabled]="!ai()?.available"
            [placeholder]="ai()?.available ? 'Describe it: “navy header band, logo right, striped lines”' : 'The system owner has not set up AI yet'" aria-label="Describe the design" (keydown.enter)="generate()" />
          <label class="btn-light cursor-pointer !py-1" [class.opacity-40]="!ai()?.available">Copy from an invoice…<input type="file" class="sr-only" [disabled]="!ai()?.available" accept=".pdf,.png,.jpg,.jpeg,.webp,.html,.htm,.xml,.rdl,.rdlc" (change)="attach($event)" /></label>
          <button class="btn !py-1" [disabled]="!ai()?.available || busy() || (!prompt.trim() && !file)" (click)="generate()">{{ busy() ? 'Working…' : 'Generate' }}</button>
          @if (file) { <span class="text-xs text-slate-400">{{ file.name }} <button class="cursor-pointer underline" (click)="file = null">remove</button></span> }
        </div>

        <div class="flex min-h-0 flex-1">
          @if (!previewing()) {
            <aside class="w-60 shrink-0 overflow-y-auto border-r border-slate-800 p-2">
              <div class="px-1 py-1 text-xs font-bold text-slate-500 uppercase">Add to the page</div>
              @for (t of tools; track t.type) {
                <button class="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-slate-800" (click)="add(t.type)">
                  <span class="rounded-lg bg-slate-800 p-2 text-blue-400"><app-icon [name]="t.icon" /></span>
                  <span class="min-w-0"><span class="block font-semibold">{{ t.name }}</span><span class="block truncate text-xs text-slate-500">{{ t.about }}</span></span>
                </button>
              }
              <div class="mt-3 border-t border-slate-800 px-1 pt-3 text-xs font-bold text-slate-500 uppercase">Page</div>
              <select class="input mt-1" aria-label="Paper" [ngModel]="design.page.size" (ngModelChange)="setPage('size', $event)"><option value="A4">A4</option><option value="letter">Letter</option><option value="receipt">80mm receipt</option></select>
              <label class="mt-2 flex items-center justify-between px-1">Page colour <input type="color" class="h-8 w-10 cursor-pointer" [ngModel]="design.page.color" (ngModelChange)="setPage('color', $event)" /></label>
              <label class="mt-2 flex items-center justify-between px-1">Accent colour <input type="color" class="h-8 w-10 cursor-pointer" [ngModel]="design.page.accent" (ngModelChange)="setPage('accent', $event)" /></label>
              <div class="mt-3 border-t border-slate-800 px-1 pt-3 text-xs font-bold text-slate-500 uppercase">Layers ({{ design.elements.length }})</div>
              @for (el of layers(); track $index) {
                <button class="flex w-full cursor-pointer gap-2 rounded px-2 py-1 text-left hover:bg-slate-800" [class.bg-blue-900]="selected() === el.i" (click)="selected.set(el.i)">
                  <span class="w-24 shrink-0 truncate">{{ toolName(el.el.type) }}</span><span class="truncate text-xs text-slate-500">{{ el.el.text || el.el.field }}</span>@if (el.el.locked) { <span class="ml-auto">🔒</span> }
                </button>
              }
            </aside>
          }

          <div class="canvas min-w-0 flex-1 overflow-auto bg-slate-900 p-6" (pointerdown)="selected.set(null)">
            <div class="relative mx-auto w-max select-none" [style.zoom]="zoom()">
              <app-template-view [template]="design" [data]="sample" [design]="!previewing()" />
              @if (!previewing()) {
                @if (grid) {
                  <div class="pointer-events-none absolute inset-0 opacity-40" [style.background-size]="step() + 'mm ' + step() + 'mm'"
                    style="background-image: linear-gradient(to right, #cbd5e1 1px, transparent 1px), linear-gradient(to bottom, #cbd5e1 1px, transparent 1px)"></div>
                }
                @for (el of design.elements; track $index; let i = $index) {
                  <div class="absolute touch-none" [attr.data-el]="el.type" [style.left.mm]="el.x" [style.top.mm]="el.y" [style.width.mm]="el.w" [style.height.mm]="el.h"
                    [class]="selected() === i ? 'outline-2 outline-blue-500' : 'hover:outline-1 hover:outline-dashed hover:outline-blue-400'"
                    [class.cursor-move]="!el.locked" (pointerdown)="grab($event, i, 'move')">
                    @if (selected() === i && !el.locked) {
                      @for (h of handles; track h.id) { <span class="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border border-blue-600 bg-white" [attr.data-handle]="h.id" [style.left.%]="h.x" [style.top.%]="h.y" [style.cursor]="h.id + '-resize'" (pointerdown)="grab($event, i, h.id)"></span> }
                    }
                  </div>
                }
              }
            </div>
          </div>

          @if (!previewing()) {
            <aside class="w-72 shrink-0 space-y-3 overflow-y-auto border-l border-slate-800 p-3">
              @if (current(); as el) {
                <div class="flex items-center gap-1">
                  <strong class="mr-auto">{{ toolName(el.type) }}</strong>
                  <button class="btn-light !p-1.5" [title]="el.locked ? 'Unlock' : 'Lock'" [attr.aria-label]="el.locked ? 'Unlock' : 'Lock'" (click)="set('locked', !el.locked)"><app-icon name="lock" /></button>
                  <button class="btn-light !p-1.5" title="Duplicate (Ctrl+D)" aria-label="Duplicate" (click)="duplicate()"><app-icon name="copy" /></button>
                  <button class="btn-light !p-1.5 !text-red-500" title="Delete" aria-label="Delete element" (click)="erase()"><app-icon name="trash" /></button>
                </div>
                <div class="grid grid-cols-4 gap-1">
                  @for (k of box; track k[0]) { <label><span class="label">{{ k[1] }}</span><input type="number" step="any" class="input !px-1.5" [attr.aria-label]="k[1]" [ngModel]="el[k[0]]" (ngModelChange)="set(k[0], num($event, el[k[0]]))" /></label> }
                </div>
                <div class="flex flex-wrap gap-1">
                  <button class="btn-light !px-2 !py-1" (click)="arrange('front')">Front</button><button class="btn-light !px-2 !py-1" (click)="arrange('back')">Back</button>
                  <button class="btn-light !px-2 !py-1" (click)="arrange('centre')">Centre</button><button class="btn-light !px-2 !py-1" (click)="arrange('full')">Full width</button>
                </div>
                @if (el.type === 'value') {
                  <label class="block"><span class="label">Shows</span><select class="input" aria-label="Shows" [ngModel]="el.field" (ngModelChange)="set('field', $event)">@for (v of values; track v[0]) { <option [value]="v[0]">{{ v[1] }}</option> }</select></label>
                  <label class="block"><span class="label">Words before it</span><input class="input" [ngModel]="el.text" (ngModelChange)="set('text', $event)" placeholder="Invoice No:" maxlength="200" /></label>
                }
                @if (el.type === 'text' || el.type === 'footer') {
                  <label class="block"><span class="label">Words</span><textarea class="input" rows="4" aria-label="Words" maxlength="2000" [ngModel]="el.text" (ngModelChange)="set('text', $event)"></textarea></label>
                  <div class="flex flex-wrap gap-1">@for (p of placeholders; track p) { <button class="badge cursor-pointer" (click)="set('text', el.text + p)">{{ p }}</button> }</div>
                }
                @if (el.type === 'logo' || el.type === 'picture') {
                  <label class="btn w-full cursor-pointer">{{ el.type === 'logo' ? 'Upload logo' : 'Upload picture' }}<input type="file" class="sr-only" accept="image/png,image/jpeg,image/webp" (change)="picture($event)" /></label>
                  <div class="flex flex-wrap gap-2">
                    @if (pictureOf(el)) { <button class="btn-light flex-1" (click)="crop(el)">Crop / turn</button> }
                    @if (el.type === 'logo' && el.src) {
                      <button class="btn-light flex-1" (click)="set('src', undefined)">Use company logo</button>
                      @if (canBrand()) { <button class="btn-light w-full" (click)="makeCompanyLogo(el.src)">Make this the company logo</button> }
                    }
                  </div>
                  <label class="block"><span class="label">How it fills the box</span><select class="input" aria-label="Fit" [ngModel]="el.fit || 'contain'" (ngModelChange)="set('fit', $event)">
                    <option value="contain">Whole picture, keep shape</option><option value="cover">Fill the box, trim edges</option><option value="stretch">Stretch to the box</option></select></label>
                  <p class="text-xs text-slate-500">Drag the corners on the page to resize.</p>
                }
                @if (el.type === 'box') { <label class="block"><span class="label">Shape</span><select class="input" [ngModel]="el.shape" (ngModelChange)="set('shape', $event)"><option value="box">Box</option><option value="ellipse">Circle / oval</option></select></label> }
                @if (el.type === 'items') {
                  <label class="block"><span class="label">Table style</span><select class="input" [ngModel]="el.tableStyle" (ngModelChange)="set('tableStyle', $event)"><option value="lines">Lines</option><option value="striped">Striped</option><option value="grid">Grid</option><option value="plain">Plain</option></select></label>
                  <div class="flex items-center gap-3"><label class="flex items-center gap-1">Heading <input type="color" class="h-8 w-10" [ngModel]="el.headFill || design.page.accent" (ngModelChange)="set('headFill', $event)" /></label>
                    <label class="flex items-center gap-1">Words <input type="color" class="h-8 w-10" [ngModel]="el.headColor" (ngModelChange)="set('headColor', $event)" /></label></div>
                  <label class="flex items-center gap-2"><input type="checkbox" [ngModel]="el.numbers" (ngModelChange)="set('numbers', $event)" /> Number the lines</label>
                }

                <div class="border-t border-slate-800 pt-2 text-xs font-bold text-slate-500 uppercase">Text</div>
                <div class="flex gap-2">
                  <select class="input" aria-label="Font" [ngModel]="el.font" (ngModelChange)="set('font', $event)">@for (f of fonts; track f[0]) { <option [value]="f[0]">{{ f[1] }}</option> }</select>
                  <input type="number" min="5" max="72" class="input !w-20" aria-label="Text size" [ngModel]="el.size" (ngModelChange)="set('size', num($event, el.size))" />
                </div>
                <div class="flex flex-wrap items-center gap-1">
                  <input type="color" class="h-8 w-10 cursor-pointer" aria-label="Text colour" [ngModel]="el.color" (ngModelChange)="set('color', $event)" />
                  @for (s of styles; track s[0]) { <button class="btn-light !px-2.5 !py-1" [class.!bg-blue-600]="el[s[0]]" [attr.aria-label]="s[2]" [attr.aria-pressed]="el[s[0]]" (click)="set(s[0], !el[s[0]])">{{ s[1] }}</button> }
                </div>
                <div class="flex gap-1">
                  @for (a of aligns; track a[0]) { <button class="btn-light !px-2 !py-1" [class.!bg-blue-600]="el.align === a[0]" [attr.aria-label]="'Align ' + a[0]" (click)="set('align', a[0])">{{ a[1] }}</button> }
                  <span class="w-2"></span>
                  @for (a of valigns; track a[0]) { <button class="btn-light !px-2 !py-1" [class.!bg-blue-600]="el.valign === a[0]" [attr.aria-label]="'Align ' + a[0]" (click)="set('valign', a[0])">{{ a[1] }}</button> }
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <label><span class="label">Letter spacing</span><input type="number" step="0.05" min="0" max="1" class="input" [ngModel]="el.spacing" (ngModelChange)="set('spacing', num($event, 0))" /></label>
                  <label><span class="label">Line height</span><input type="number" step="0.1" min="0.8" max="3" class="input" [ngModel]="el.lineHeight" (ngModelChange)="set('lineHeight', num($event, 1.35))" /></label>
                </div>

                <div class="border-t border-slate-800 pt-2 text-xs font-bold text-slate-500 uppercase">{{ el.type === 'line' ? 'Line colour' : 'Box' }}</div>
                <div class="flex flex-wrap items-center gap-2">
                  <label class="flex items-center gap-1"><input type="checkbox" [ngModel]="!!el.fill" (ngModelChange)="set('fill', $event ? design.page.accent : '')" /> Fill</label>
                  <input type="color" class="h-8 w-10" aria-label="Fill colour" [ngModel]="el.fill || '#ffffff'" (ngModelChange)="set('fill', $event)" />
                  <label class="flex items-center gap-1"><input type="checkbox" [ngModel]="!!el.fill2" (ngModelChange)="set('fill2', $event ? '#db2777' : '')" /> Gradient</label>
                  <input type="color" class="h-8 w-10" aria-label="Second colour" [ngModel]="el.fill2 || '#ffffff'" (ngModelChange)="set('fill2', $event)" />
                  <select class="input !w-auto" aria-label="Gradient direction" [ngModel]="el.gradient" (ngModelChange)="set('gradient', $event)"><option value="right">→</option><option value="down">↓</option><option value="diagonal">↘</option></select>
                </div>
                <div class="flex items-center gap-2">
                  <label class="flex items-center gap-1"><input type="checkbox" [ngModel]="el.borderWidth > 0" (ngModelChange)="set('borderWidth', $event ? 0.4 : 0)" /> Border</label>
                  <input type="color" class="h-8 w-10" aria-label="Border colour" [ngModel]="el.borderColor || '#94a3b8'" (ngModelChange)="set('borderColor', $event)" />
                  <input type="number" step="0.1" min="0" max="5" class="input !w-20" aria-label="Border thickness" [ngModel]="el.borderWidth" (ngModelChange)="set('borderWidth', num($event, 0))" />
                </div>
                <div class="grid grid-cols-3 gap-2">
                  <label><span class="label">Corners</span><input type="number" min="0" max="40" class="input" [ngModel]="el.radius" (ngModelChange)="set('radius', num($event, 0))" /></label>
                  <label><span class="label">Inside</span><input type="number" min="0" max="20" class="input" [ngModel]="el.padding" (ngModelChange)="set('padding', num($event, 0))" /></label>
                  <label><span class="label">Opacity</span><input type="number" step="0.1" min="0.1" max="1" class="input" [ngModel]="el.opacity" (ngModelChange)="set('opacity', num($event, 1))" /></label>
                </div>
              } @else {
                <p class="text-slate-500">Click something on the page to change it. Drag to move it, or drag a corner to resize.</p>
                <p class="text-xs text-slate-500">Arrow keys nudge (Shift = 10×), Delete removes, Ctrl+D duplicates, Ctrl+Z undoes.</p>
              }
            </aside>
          }
        </div>
      </div>
      @if (cropping(); as source) { <app-cropper [source]="source" (done)="cropped($event)" (cancelled)="cropping.set(null)" /> }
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
  readonly tools = TOOLS;
  readonly values = VALUES;
  readonly fonts = [['sans', 'Modern'], ['arial', 'Arial'], ['verdana', 'Verdana'], ['trebuchet', 'Trebuchet'], ['georgia', 'Georgia'], ['times', 'Times'], ['mono', 'Typewriter']];
  readonly box: ['x' | 'y' | 'w' | 'h', string][] = [['x', 'X'], ['y', 'Y'], ['w', 'Width'], ['h', 'Height']];
  readonly styles: ['bold' | 'italic' | 'underline' | 'upper', string, string][] = [['bold', 'B', 'Bold'], ['italic', 'I', 'Italic'], ['underline', 'U', 'Underline'], ['upper', 'AA', 'Capitals']];
  readonly aligns: [Element['align'], string][] = [['left', '⇤'], ['center', '↔'], ['right', '⇥']];
  readonly valigns: [Element['valign'], string][] = [['top', '⤒'], ['middle', '↕'], ['bottom', '⤓']];
  readonly handles = [['nw', 0, 0], ['n', 50, 0], ['ne', 100, 0], ['e', 100, 50], ['se', 100, 100], ['s', 50, 100], ['sw', 0, 100], ['w', 0, 50]].map(([id, x, y]) => ({ id: id as string, x, y }));
  readonly placeholders = ['{company}', '{address}', '{phone}', '{email}', '{tin}', '{vat}', '{number}', '{total}', '{party}'];
  readonly templates = signal<Saved[]>([]);
  readonly ai = signal<Ai | null>(null);
  readonly editing = signal(false);
  readonly previewing = signal(false);
  readonly selected = signal<number | null>(null);
  readonly busy = signal(false);
  readonly zoom = signal(1);
  readonly cropping = signal<string | null>(null);

  design: Template = copy(PRESETS[0].template);
  past: Template[] = [];
  future: Template[] = [];
  grid = 2;
  id: number | null = null;
  name = '';
  documentType = '*';
  isDefault = false;
  shared = true;
  prompt = '';
  file: Attachment | null = null;
  aiForm = { apiKey: '', model: 'claude-opus-5-5', enabled: true };
  private dragging: Drag | null = null;
  private lastEdit = '';

  async ngOnInit(): Promise<void> {
    await this.load();
    await this.run(async () => {
      const ai = await firstValueFrom(this.http.get<Ai>('/api/document-templates/ai'));
      this.ai.set(ai);
      if (ai.owner) this.aiForm = { apiKey: '', model: ai.model!, enabled: ai.enabled! };
    });
  }

  /** What sharing reaches from where you are. */
  everywhere(): string {
    const me = this.session.me();
    return me?.systemOwner && me.tenantId === me.homeTenantId ? 'Every organisation' : 'All companies';
  }

  can(action: string): boolean {
    return this.session.can(`SET.TEMPLATE.${action}`);
  }

  typeName(type: string): string {
    return this.types.find(t => t[0] === type)?.[1] ?? type;
  }

  toolName(type: ElementType): string {
    return this.tools.find(t => t.type === type)?.name ?? type;
  }

  percent(): number {
    return Math.round(this.zoom() * 100);
  }

  step(): number {
    return this.grid < 2 ? 5 : this.grid;
  }

  private load(): Promise<void> {
    return this.run(async () => this.templates.set((await firstValueFrom(this.http.get<Saved[]>('/api/document-templates')))
      .map(t => ({ ...t, spec: usable(t.spec) ? t.spec : PRESETS[0].template }))));
  }

  // ---- opening and closing

  start(template: Template, name: string): void {
    this.id = null;
    this.name = this.unique(name);
    this.documentType = '*';
    this.isDefault = false;
    this.shared = true;
    this.show(template);
  }

  open(t: Saved): void {
    this.id = t.id;
    this.name = t.name;
    this.documentType = t.documentType;
    this.isDefault = t.isDefault;
    this.shared = t.shared;
    this.show(t.spec);
  }

  duplicateDesign(t: Saved): void {
    this.start(t.spec, `${t.name} copy`);
    this.documentType = t.documentType;
  }

  private show(template: Template): void {
    this.design = copy(template);
    this.past = [];
    this.future = [];
    this.file = null;
    this.prompt = '';
    this.selected.set(null);
    this.previewing.set(false);
    this.zoom.set(template.page.size === 'receipt' ? 1.6 : 1);
    this.editing.set(true);
  }

  private unique(name: string): string {
    let next = name.slice(0, 74);
    for (let n = 2; this.templates().some(t => t.name === next); n++) next = `${name.slice(0, 74)} ${n}`;
    return next;
  }

  back(): void {
    if (this.past.length && !confirm('Leave without saving your changes?')) return;
    this.editing.set(false);
  }

  // ---- changing the page

  current(): Element | null {
    const i = this.selected();
    return i === null ? null : this.design.elements[i] ?? null;
  }

  layers(): { el: Element; i: number }[] {
    return this.design.elements.map((el, i) => ({ el, i })).reverse();
  }

  /** Every change goes through here, so it can be undone. Repeated typing in one box counts as one change. */
  private commit(next: Template, edit = ''): void {
    if (!edit || edit !== this.lastEdit) this.past = [...this.past.slice(-80), this.design];
    this.lastEdit = edit;
    this.future = [];
    this.design = next;
  }

  private replace(i: number, changes: Partial<Element>): Template {
    return { ...this.design, elements: this.design.elements.map((el, n) => n === i ? { ...el, ...changes } : el) };
  }

  num(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  set(key: keyof Element, value: unknown): void {
    const i = this.selected();
    if (i !== null) this.commit(this.replace(i, { [key]: value }), `${i}.${key}`);
  }

  setPage(key: keyof Template['page'], value: string): void {
    this.commit({ ...this.design, page: { ...this.design.page, [key]: value } }, `page.${key}`);
  }

  add(type: ElementType): void {
    const tool = this.tools.find(t => t.type === type)!;
    const width = PAGE_SIZES[this.design.page.size][0];
    const w = Math.min(tool.w, width - 6);
    const extra: Partial<Element> = type === 'text' ? { text: 'Thank you, {party}.' } : type === 'box' ? { fill: '#e2e8f0' } : type === 'line' ? { fill: this.design.page.accent } : {};
    this.commit({ ...this.design, elements: [...this.design.elements, element(type, (width - w) / 2, 20, w, tool.h, extra)] });
    this.selected.set(this.design.elements.length - 1);
  }

  duplicate(): void {
    const el = this.current();
    if (!el) return;
    this.commit({ ...this.design, elements: [...this.design.elements, { ...el, x: el.x + 4, y: el.y + 4, locked: false }] });
    this.selected.set(this.design.elements.length - 1);
  }

  erase(): void {
    const i = this.selected();
    if (i === null) return;
    this.commit({ ...this.design, elements: this.design.elements.filter((_, n) => n !== i) });
    this.selected.set(null);
  }

  arrange(how: 'front' | 'back' | 'centre' | 'full'): void {
    const i = this.selected(), el = this.current();
    if (i === null || !el) return;
    const width = PAGE_SIZES[this.design.page.size][0];
    if (how === 'centre') this.commit(this.replace(i, { x: (width - el.w) / 2 }));
    else if (how === 'full') this.commit(this.replace(i, { x: 0, w: width }));
    else {
      const rest = this.design.elements.filter((_, n) => n !== i);
      this.commit({ ...this.design, elements: how === 'front' ? [...rest, el] : [el, ...rest] });
      this.selected.set(how === 'front' ? rest.length : 0);
    }
  }

  undo(): void {
    const previous = this.past.pop();
    if (!previous) return;
    this.future.push(this.design);
    this.design = previous;
    this.lastEdit = '';
    this.selected.set(null);
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.design);
    this.design = next;
    this.lastEdit = '';
  }

  scale(by: number): void {
    this.zoom.set(Math.min(2.5, Math.max(0.4, Math.round((this.zoom() + by) * 10) / 10)));
  }

  // ---- dragging and keys

  grab(event: PointerEvent, i: number, handle: string): void {
    event.stopPropagation();
    event.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    this.selected.set(i);
    this.lastEdit = '';
    const el = this.design.elements[i];
    if (!el.locked) this.dragging = { x: event.clientX, y: event.clientY, start: el, before: this.design, handle, moved: false };
  }

  drag(event: PointerEvent): void {
    const d = this.dragging, i = this.selected();
    if (!d || i === null) return;
    const dx = (event.clientX - d.x) / PX / this.zoom(), dy = (event.clientY - d.y) / PX / this.zoom();
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 0.5) return;
    d.moved = true;
    const snap = (v: number) => this.grid ? Math.round(v / this.grid) * this.grid : Math.round(v * 10) / 10;
    let { x, y, w, h } = d.start;
    if (d.handle === 'move') {
      x = snap(x + dx);
      y = snap(y + dy);
    } else {
      const right = x + w, bottom = y + h;
      if (d.handle.includes('w')) { x = Math.min(snap(x + dx), right - 2); w = right - x; }
      if (d.handle.includes('e')) w = Math.max(2, snap(right + dx) - x);
      if (d.handle.includes('n')) { y = Math.min(snap(y + dy), bottom - 1); h = bottom - y; }
      if (d.handle.includes('s')) h = Math.max(1, snap(bottom + dy) - y);
    }
    this.design = this.replace(i, { x, y, w, h });
  }

  release(): void {
    if (this.dragging?.moved) {
      this.past = [...this.past.slice(-80), this.dragging.before];
      this.future = [];
    }
    this.dragging = null;
  }

  key(event: KeyboardEvent): void {
    if (!this.editing() || this.previewing() || (event.target as HTMLElement).closest('input, textarea, select')) return;
    const ctrl = event.ctrlKey || event.metaKey, k = event.key.toLowerCase();
    const el = this.current(), i = this.selected();
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] };
    if (ctrl && k === 'z') this.undo();
    else if (ctrl && k === 'y') this.redo();
    else if (ctrl && k === 'd') this.duplicate();
    else if (ctrl) return;
    else if (k === 'delete' || k === 'backspace') this.erase();
    else if (moves[k] && el && i !== null && !el.locked) this.commit(this.replace(i, { x: el.x + moves[k][0], y: el.y + moves[k][1] }), `${i}.nudge`);
    else return;
    event.preventDefault();
  }

  // ---- saving, importing, AI

  async save(): Promise<void> {
    if (!this.name.trim()) {
      this.toast.error('Give the design a name');
      return;
    }
    this.busy.set(true);
    await this.run(async () => {
      const body = { name: this.name, documentType: this.documentType, isDefault: this.isDefault, shared: this.shared, spec: this.design };
      if (this.id) await firstValueFrom(this.http.put(`/api/document-templates/${this.id}`, body));
      else this.id = (await firstValueFrom(this.http.post<{ id: number }>('/api/document-templates', body))).id;
      this.past = [];
      this.toast.success(this.isDefault ? `Saved. ${this.typeName(this.documentType)} now print with this design${this.shared ? '' : ' in this company only'}` : 'Saved. Tick Default to print with it');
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
        current: this.file ? null : { page: before.page, elements: before.elements.map(({ src, ...rest }) => rest) },
      }));
      if (!spec.elements.length) throw new Error('The AI sent an empty design. Please try again');
      // Pictures already placed are put back.
      const logo = before.elements.find(e => e.type === 'logo' && e.src)?.src;
      this.commit({ page: spec.page, elements: [...spec.elements.map(e => e.type === 'logo' && logo ? { ...e, src: logo } : e), ...before.elements.filter(e => e.type === 'picture' && e.src)] });
      this.selected.set(null);
      this.file = null;
      this.toast.success('Here it is. Change anything, then save (Ctrl+Z goes back)');
    });
    this.busy.set(false);
  }

  async attach(event: Event): Promise<void> {
    const file = this.chosen(event);
    if (file) this.file = await this.encode(file);
  }

  async picture(event: Event): Promise<void> {
    const file = this.chosen(event);
    if (!file) return;
    const { mediaType, data } = await this.encode(file);
    // Cropping also shrinks a large photo to a size that can be stored.
    this.cropping.set(`data:${mediaType};base64,${data}`);
  }

  pictureOf(el: Element): string {
    return el.src || (el.type === 'logo' ? this.session.me()?.settings['brand.logo'] ?? '' : '');
  }

  crop(el: Element): void {
    this.cropping.set(this.pictureOf(el));
  }

  cropped(result: string): void {
    this.cropping.set(null);
    this.set('src', result);
  }

  canBrand(): boolean {
    return this.session.can('SET.GENERAL.EDIT');
  }

  /** The company logo is used by the sidebar and every design that has no picture of its own. */
  makeCompanyLogo(src: string): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.put('/api/settings/COMPANY', { 'brand.logo': src }));
      await this.session.load();
      this.set('src', undefined);
      this.toast.success('Company logo changed');
    });
  }

  /** Our own exported file opens directly; anything from another system is copied by the AI. */
  async importFile(event: Event): Promise<void> {
    const file = this.chosen(event);
    if (!file) return;
    if (/\.json$/i.test(file.name)) {
      await this.run(async () => {
        const found = JSON.parse(await file.text());
        const spec: Template = found.spec ?? found;
        if (!usable(spec)) throw new Error('That is not a design exported from this system');
        const elements = spec.elements.filter(e => this.tools.some(t => t.type === e.type)).map(e => element(e.type, e.x, e.y, e.w, e.h, e));
        this.start({ page: { ...PRESETS[0].template.page, ...spec.page }, elements }, found.name ?? 'Imported');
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

  private chosen(event: Event): File | null {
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
