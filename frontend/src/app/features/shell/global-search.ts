import { HttpClient } from '@angular/common/http';
import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, debounceTime, of, switchMap } from 'rxjs';
import { Session } from '../../core/session';
import { Icon } from '../../shared/icon';

interface Hit { type: string; title: string; subtitle: string | null; route: string; term: string | null }

/** Ctrl+K search over menu screens and records the user is allowed to see. */
@Component({
  selector: 'app-global-search',
  imports: [Icon],
  host: { '(document:keydown)': 'shortcut($event)' },
  template: `
    <button class="btn-light !justify-start text-slate-400 md:w-72" aria-label="Search" (click)="show()">
      <app-icon name="search" /><span class="mr-auto hidden md:inline">Search anything…</span><kbd class="badge hidden md:inline">Ctrl K</kbd>
    </button>
    @if (open()) {
      <div class="fixed inset-0 z-40 h-screen bg-slate-900/50 p-4 backdrop-blur-sm" (click)="open.set(false)">
        <div class="card mx-auto mt-16 max-w-xl !p-0" role="dialog" aria-label="Search" (click)="$event.stopPropagation()">
          <div class="flex items-center gap-2 border-b border-slate-200 px-4 dark:border-slate-800">
            <app-icon name="search" />
            <input #box class="w-full bg-transparent py-3 text-base outline-none" placeholder="Screens, users, branches, companies…"
              aria-label="Search term" [value]="term()" (input)="type(box.value)" (keydown)="keys($event)" />
          </div>
          <div class="max-h-96 overflow-y-auto p-2">
            @for (hit of results(); track $index) {
              <button class="menu-item" [class.bg-slate-100]="$index === active()" [class.dark:bg-slate-800]="$index === active()"
                (click)="go(hit)" (mouseenter)="active.set($index)">
                <span class="badge w-24 text-center">{{ hit.type }}</span>
                <span class="min-w-0 flex-1 truncate">{{ hit.title }}</span>
                <span class="max-w-52 truncate text-xs text-slate-400">{{ hit.subtitle }}</span>
              </button>
            } @empty {
              <p class="p-4 text-center text-slate-400">{{ term().length < 2 ? 'Type to search' : 'No matches' }}</p>
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class GlobalSearch {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(Session);
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');

  readonly open = signal(false);
  readonly term = signal('');
  readonly active = signal(0);

  private readonly records = toSignal(
    toObservable(this.term).pipe(
      debounceTime(250),
      switchMap(q => q.trim().length < 2
        ? of([] as Hit[])
        : this.http.get<Hit[]>('/api/search', { params: { q } }).pipe(catchError(() => of([] as Hit[])))),
    ),
    { initialValue: [] as Hit[] },
  );

  private readonly screens = computed<Hit[]>(() => {
    const q = this.term().trim().toLowerCase();
    return (this.session.me()?.menu ?? []).flatMap(s => s.modules.flatMap(m => m.items
      .filter(i => !q || `${m.name} ${i.name}`.toLowerCase().includes(q))
      .map(i => ({ type: 'Screen', title: i.name, subtitle: m.name, route: i.route, term: null }))));
  });

  readonly results = computed(() => [...this.screens().slice(0, 8), ...this.records()]);

  show(): void {
    this.term.set('');
    this.active.set(0);
    this.open.set(true);
    setTimeout(() => this.box()?.nativeElement.focus());
  }

  shortcut(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      this.show();
    } else if (e.key === 'Escape') {
      this.open.set(false);
    }
  }

  type(value: string): void {
    this.term.set(value);
    this.active.set(0);
  }

  keys(e: KeyboardEvent): void {
    const count = this.results().length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.active.set(count ? (this.active() + (e.key === 'ArrowDown' ? 1 : count - 1)) % count : 0);
    } else if (e.key === 'Enter' && this.results()[this.active()]) {
      this.go(this.results()[this.active()]);
    }
  }

  go(hit: Hit): void {
    this.open.set(false);
    this.router.navigate([hit.route], { queryParams: hit.term ? { q: hit.term } : {} });
  }
}
