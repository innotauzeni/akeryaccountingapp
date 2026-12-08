import { HttpClient } from '@angular/common/http';
import { inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

/** What these screens share: loading, saving with a message, and permissions. */
export abstract class Screen {
  protected readonly http = inject(HttpClient);
  protected readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly busy = signal(false);
  readonly today = new Date().toISOString().slice(0, 10);

  can(permission: string): boolean {
    return this.session.can(permission);
  }

  abstract load(): Promise<unknown>;

  protected get<T>(url: string): Promise<T> {
    return firstValueFrom(this.http.get<T>(url));
  }

  /** Sends, says it worked, and reads the page again. Returns false if the server refused. */
  protected async send(method: 'post' | 'put', url: string, body: unknown, done = 'Saved'): Promise<boolean> {
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.request(method, url, { body }));
      this.toast.success(done);
      await this.load();
      return true;
    } catch (e) {
      this.toast.error(message(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
