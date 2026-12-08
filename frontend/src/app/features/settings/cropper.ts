import { Component, ElementRef, input, OnInit, output, signal, viewChild } from '@angular/core';

/** The part of the picture to keep, as fractions of it. */
interface Area { x: number; y: number; w: number; h: number }

const LIMIT = 650_000; // characters of the stored picture, about 480 KB

/** Crop and turn a picture before it goes on a design. What comes out is always small enough to store. */
@Component({
  selector: 'app-cropper',
  host: { '(document:pointermove)': 'move($event)', '(document:pointerup)': 'drag = null' },
  template: `
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div class="flex max-h-full flex-col rounded-2xl bg-white p-4 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
        <h2 class="text-lg font-bold">Crop picture</h2>
        <p class="mb-3 text-sm text-slate-500">Drag the box to move it, or drag a corner or side to choose what to keep.</p>
        <div class="relative mx-auto touch-none overflow-hidden select-none" style="background: repeating-conic-gradient(#e2e8f0 0 25%, #fff 0 50%) 0 0 / 16px 16px">
          <img #picture [src]="image()" alt="Picture being cropped" draggable="false" class="block max-h-[55vh] max-w-[75vw]" />
          <div class="absolute cursor-move border-2 border-blue-500" style="box-shadow: 0 0 0 9999px rgb(0 0 0 / 0.5)" data-crop
            [style.left.%]="area().x * 100" [style.top.%]="area().y * 100" [style.width.%]="area().w * 100" [style.height.%]="area().h * 100" (pointerdown)="grab($event, 'move')">
            @for (h of handles; track h.id) { <span class="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 border border-blue-600 bg-white" [attr.data-crop-handle]="h.id" [style.left.%]="h.x" [style.top.%]="h.y" [style.cursor]="h.id + '-resize'" (pointerdown)="grab($event, h.id)"></span> }
          </div>
        </div>
        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <button class="btn-light mr-auto" (click)="turn()">⟳ Turn</button>
          <button class="btn-light" (click)="reset()">Whole picture</button>
          <button class="btn-light" (click)="cancelled.emit()">Cancel</button>
          <button class="btn" (click)="apply()">Use picture</button>
        </div>
      </div>
    </div>
  `,
})
export class Cropper implements OnInit {
  readonly source = input.required<string>();
  readonly done = output<string>();
  readonly cancelled = output<void>();
  private readonly picture = viewChild.required<ElementRef<HTMLImageElement>>('picture');

  readonly image = signal('');
  readonly area = signal<Area>({ x: 0, y: 0, w: 1, h: 1 });
  readonly handles = [['nw', 0, 0], ['n', 50, 0], ['ne', 100, 0], ['e', 100, 50], ['se', 100, 100], ['s', 50, 100], ['sw', 0, 100], ['w', 0, 50]].map(([id, x, y]) => ({ id: id as string, x, y }));
  drag: { x: number; y: number; start: Area; handle: string } | null = null;

  ngOnInit(): void {
    this.image.set(this.source());
  }

  grab(event: PointerEvent, handle: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.drag = { x: event.clientX, y: event.clientY, start: this.area(), handle };
  }

  move(event: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const shown = this.picture().nativeElement.getBoundingClientRect();
    const dx = (event.clientX - d.x) / shown.width, dy = (event.clientY - d.y) / shown.height;
    const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
    let { x, y, w, h } = d.start;
    if (d.handle === 'move') {
      x = clamp(x + dx, 0, 1 - w);
      y = clamp(y + dy, 0, 1 - h);
    } else {
      const right = x + w, bottom = y + h;
      if (d.handle.includes('w')) { x = clamp(x + dx, 0, right - 0.03); w = right - x; }
      if (d.handle.includes('e')) w = clamp(right + dx, x + 0.03, 1) - x;
      if (d.handle.includes('n')) { y = clamp(y + dy, 0, bottom - 0.03); h = bottom - y; }
      if (d.handle.includes('s')) h = clamp(bottom + dy, y + 0.03, 1) - y;
    }
    this.area.set({ x, y, w, h });
  }

  reset(): void {
    this.area.set({ x: 0, y: 0, w: 1, h: 1 });
  }

  turn(): void {
    const img = this.picture().nativeElement;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalHeight;
    canvas.height = img.naturalWidth;
    const c = canvas.getContext('2d')!;
    c.translate(canvas.width, 0);
    c.rotate(Math.PI / 2);
    c.drawImage(img, 0, 0);
    this.image.set(canvas.toDataURL('image/png'));
    this.reset();
  }

  apply(): void {
    const img = this.picture().nativeElement;
    const { x, y, w, h } = this.area();
    const width = img.naturalWidth * w, height = img.naturalHeight * h;
    // PNG keeps a see-through background; smaller sizes are tried until it fits.
    let result = '';
    for (let side = 1200; side >= 150; side = Math.round(side * 0.75)) {
      const scale = Math.min(1, side / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext('2d')!.drawImage(img, img.naturalWidth * x, img.naturalHeight * y, width, height, 0, 0, canvas.width, canvas.height);
      result = canvas.toDataURL('image/png');
      if (result.length <= LIMIT) break;
    }
    this.done.emit(result);
  }
}
