import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Rule { code: string; risk: string; title: string; first: string; second: string }
interface Finding { rule: string; risk: string; title: string; firstPermission: string; secondPermission: string; userId: number; user: string; email: string; branch: string; roles: string[]; singleRole: boolean }
interface Report { rules: Rule[]; findings: Finding[]; people: number }

/** People who can do two things that one person should not do alone. */
@Component({
  template: `
    <div class="mb-4">
      <h1 class="text-2xl font-bold">Separation of duties</h1>
      <p class="text-slate-500">People whose access lets them both start and approve the same thing</p>
    </div>
    @if (report(); as r) {
      <div class="card mb-4">
        @if (r.findings.length) {
          <p><b>{{ r.findings.length }}</b> conflict{{ r.findings.length === 1 ? '' : 's' }} found, affecting <b>{{ r.people }}</b> {{ r.people === 1 ? 'person' : 'people' }}.
            Fix them by giving the two permissions to different people, or accept the risk and keep a record of why.</p>
        } @else { <p class="text-emerald-600">No conflicts: nobody here can both start and approve the same thing.</p> }
        <p class="mt-1 text-xs text-slate-400">Checked against {{ r.rules.length }} rules. The owner of the whole system is not included.</p>
      </div>
      @if (r.findings.length) {
        <div class="card overflow-x-auto !p-0">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Risk</th><th class="px-3 py-2">Person</th><th class="px-3 py-2">Branch</th><th class="px-3 py-2">Conflict</th><th class="px-3 py-2">Through role</th></tr></thead>
            <tbody>
              @for (f of r.findings; track $index) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-3 py-2 font-medium" [class.text-red-600]="f.risk === 'HIGH'" [class.text-amber-600]="f.risk === 'MEDIUM'">{{ f.risk }}</td>
                  <td class="px-3 py-2">{{ f.user }}<br><span class="text-xs text-slate-400">{{ f.email }}</span></td>
                  <td class="px-3 py-2">{{ f.branch }}</td>
                  <td class="px-3 py-2">{{ f.title }}<br><span class="text-xs text-slate-400">{{ f.firstPermission }} + {{ f.secondPermission }}</span></td>
                  <td class="px-3 py-2">{{ f.roles.join(', ') }}@if (f.singleRole) { <br><span class="text-xs text-slate-400">one role holds both</span> }</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
})
export class Separation implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly report = signal<Report | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.report.set(await firstValueFrom(this.http.get<Report>('/api/security/separation')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
