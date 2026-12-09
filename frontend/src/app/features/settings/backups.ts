import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Screen } from '../operations/base';

interface Backup { id: number; fileName: string; sizeBytes: number; kind: string; status: string; message: string | null; seconds: number; createdBy: string; createdAt: string }
interface Settings { folder: string; program: string; programFound: boolean; scheduled: boolean; schedule: string; keepDays: number; running: boolean }

@Component({
  imports: [DatePipe, DecimalPipe, Icon],
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Database backups</h1>
        <p class="text-slate-500">A copy of every organisation's records. Only the system owner sees this page</p>
      </div>
      @if (can('LOG.BACKUP.CREATE')) {
        <button class="btn" [disabled]="busy() || !settings()?.programFound" (click)="backUp()"><app-icon name="download" /> {{ busy() ? 'Backing up…' : 'Back up now' }}</button>
      }
    </div>

    @if (settings(); as s) {
      @if (!s.programFound) {
        <div class="card mb-3 !border-red-400 text-red-700" role="alert">
          The backup program <b>{{ s.program }}</b> was not found on the server. Install MySQL's client tools, or set BACKUP_MYSQLDUMP to the full path of mysqldump, then restart.
        </div>
      }
      <div class="card mb-3 grid gap-x-8 gap-y-1 sm:grid-cols-2">
        <p><span class="text-slate-500">Saved in </span>{{ s.folder }}</p>
        <p><span class="text-slate-500">Automatic backup </span>{{ s.scheduled ? 'on, schedule ' + s.schedule : 'off' }}</p>
        <p><span class="text-slate-500">Kept for </span>{{ s.keepDays }} days</p>
        <p><span class="text-slate-500">Last good backup </span>{{ lastGood() ? (lastGood()!.createdAt | date: 'dd MMM yyyy, HH:mm') : 'none yet' }}</p>
        <p class="text-sm text-slate-500 sm:col-span-2">Backups on the same disk are lost with the disk. Download them regularly, or copy the folder somewhere else, and store them safely: they contain every client's records.</p>
      </div>
    }

    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left tabular-nums">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">When</th><th class="px-4 py-3">File</th><th class="px-4 py-3 text-right">Size</th><th class="px-4 py-3">How</th><th class="px-4 py-3">Result</th><th class="px-4 py-3">By</th><th class="px-4 py-3"></th></tr></thead>
        <tbody>
          @for (b of items(); track b.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-4 py-2 whitespace-nowrap">{{ b.createdAt | date: 'dd MMM yyyy, HH:mm' }}</td>
              <td class="px-4 py-2">{{ b.status === 'DONE' ? b.fileName : '' }}</td>
              <td class="px-4 py-2 text-right">{{ b.status === 'DONE' ? (b.sizeBytes / 1048576 | number: '1.1-1') + ' MB' : '' }}</td>
              <td class="px-4 py-2">{{ b.kind === 'MANUAL' ? 'By hand' : 'Automatic' }}</td>
              <td class="px-4 py-2"><span class="badge" [class]="b.status === 'DONE' ? 'badge-green' : 'badge-red'">{{ b.status === 'DONE' ? 'Done in ' + b.seconds + 's' : 'Failed' }}</span>
                @if (b.message) { <span class="block max-w-96 truncate text-xs text-red-600" [title]="b.message">{{ b.message }}</span> }</td>
              <td class="px-4 py-2">{{ b.createdBy }}</td>
              <td class="px-4 py-1.5 text-right whitespace-nowrap">
                @if (b.status === 'DONE' && can('LOG.BACKUP.EXPORT')) {
                  <button class="btn-icon" title="Download" aria-label="Download" (click)="download(b)"><app-icon name="download" /></button>
                }
                @if (can('LOG.BACKUP.DELETE')) {
                  <button class="btn-icon !text-red-600" title="Delete" aria-label="Delete" (click)="remove(b)"><app-icon name="trash" /></button>
                }
              </td>
            </tr>
          } @empty { <tr><td colspan="7" class="px-4 py-12 text-center text-slate-400">No backups yet</td></tr> }
        </tbody>
      </table>
    </div>
  `,
})
export class Backups extends Screen implements OnInit {
  readonly settings = signal<Settings | null>(null);
  readonly items = signal<Backup[]>([]);

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    const r = await this.get<{ settings: Settings; items: Backup[] }>('/api/backups');
    this.settings.set(r.settings);
    this.items.set(r.items);
  }

  lastGood(): Backup | undefined {
    return this.items().find(b => b.status === 'DONE');
  }

  async backUp(): Promise<void> {
    await this.send('post', '/api/backups', {}, 'Backup saved');
    await this.run(() => this.load()); // a failed backup is also recorded
  }

  async download(b: Backup): Promise<void> {
    await this.run(async () => {
      const file = await firstValueFrom(this.http.get(`/api/backups/${b.id}/download`, { responseType: 'blob' }));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = b.fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  }

  async remove(b: Backup): Promise<void> {
    if (!confirm(`Delete this backup${b.status === 'DONE' ? ' (' + b.fileName + ')' : ' record'}? It cannot be brought back.`)) return;
    try {
      await firstValueFrom(this.http.delete(`/api/backups/${b.id}`));
      this.toast.success('Deleted');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
