import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';

interface Tracked {
  number: string; status: string; origin: string; destination: string; cargo: string; packages: number | null; deliveryDue: string | null; deliveredAt: string | null; receivedBy: string | null; carrier: string;
  events: { at: string; status: string; location: string | null; note: string | null }[];
}

/** The page a customer opens from the tracking link: no sign-in, no prices, only where the goods are. */
@Component({
  template: `
    <main class="mx-auto min-h-screen max-w-xl p-4 sm:p-8">
      @if (job(); as j) {
        <div class="rounded-2xl bg-white p-6 shadow dark:bg-slate-900">
          <p class="text-sm text-slate-500">{{ j.carrier }}</p>
          <h1 class="text-xl font-bold">Delivery {{ j.number }}</h1>
          <p class="mt-1 text-slate-600 dark:text-slate-300">{{ j.cargo }}@if (j.packages) { , {{ j.packages }} packages }</p>
          <div class="my-5 flex items-center gap-2" aria-label="Progress">
            @for (s of stages; track s.key) {
              <div class="flex-1">
                <div class="h-2 rounded-full" [class]="reached(j, s.key) ? (j.status === 'FAILED' || j.status === 'CANCELLED' ? 'bg-red-500' : 'bg-emerald-500') : 'bg-slate-200 dark:bg-slate-700'"></div>
                <div class="mt-1 text-xs" [class.font-bold]="current(j) === s.key">{{ s.label }}</div>
              </div>
            }
          </div>
          @if (j.status === 'FAILED') { <p class="mb-3 rounded-lg bg-red-50 p-3 text-red-700">The delivery could not be completed. The carrier will contact you.</p> }
          @if (j.status === 'CANCELLED') { <p class="mb-3 rounded-lg bg-red-50 p-3 text-red-700">This job was cancelled.</p> }
          <dl class="grid grid-cols-2 gap-3 text-sm">
            <div><dt class="text-slate-500">From</dt><dd class="font-medium">{{ j.origin }}</dd></div>
            <div><dt class="text-slate-500">To</dt><dd class="font-medium">{{ j.destination }}</dd></div>
            @if (j.deliveryDue) { <div><dt class="text-slate-500">Expected by</dt><dd class="font-medium">{{ j.deliveryDue }}</dd></div> }
            @if (j.deliveredAt) { <div><dt class="text-slate-500">Delivered</dt><dd class="font-medium">{{ j.deliveredAt.slice(0, 16) }} UTC@if (j.receivedBy) { , {{ j.receivedBy }} }</dd></div> }
          </dl>
          <h2 class="mt-6 mb-2 font-semibold">Journey</h2>
          <ol class="space-y-3 border-l-2 border-slate-200 pl-4 dark:border-slate-700">
            @for (e of reversed(j); track $index) {
              <li><div class="text-xs text-slate-500">{{ e.at.slice(0, 16) }} UTC</div><div class="font-medium">{{ e.note }}</div>@if (e.location) { <div class="text-sm text-slate-500">{{ e.location }}</div> }</li>
            }
          </ol>
        </div>
      } @else if (error()) {
        <div class="rounded-2xl bg-white p-6 text-center shadow dark:bg-slate-900"><h1 class="text-xl font-bold">We could not find that delivery</h1><p class="mt-2 text-slate-500">{{ error() }}</p></div>
      }
    </main>
  `,
})
export class Track implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);

  readonly job = signal<Tracked | null>(null);
  readonly error = signal('');
  readonly stages = [{ key: 'BOOKED', label: 'Booked' }, { key: 'DISPATCHED', label: 'On the road' }, { key: 'DELIVERED', label: 'Delivered' }];

  async ngOnInit(): Promise<void> {
    try {
      this.job.set(await firstValueFrom(this.http.get<Tracked>(`/api/public/track/${encodeURIComponent(this.route.snapshot.paramMap.get('token') ?? '')}`)));
    } catch (e) {
      this.error.set(message(e) === 'Not found' ? 'Check the link or the code you were given.' : message(e));
    }
  }

  /** The stage the job counts as being at: a failed job was on the road, a cancelled one never left. */
  current(j: Tracked): string {
    return j.status === 'FAILED' ? 'DISPATCHED' : j.status === 'CANCELLED' ? 'BOOKED' : j.status;
  }

  reached(j: Tracked, stage: string): boolean {
    const order = ['BOOKED', 'DISPATCHED', 'DELIVERED'];
    return order.indexOf(stage) <= order.indexOf(this.current(j));
  }

  reversed(j: Tracked) {
    return [...j.events].reverse();
  }
}
