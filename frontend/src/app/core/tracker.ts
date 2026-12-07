import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Session } from './session';

/**
 * Reports the open screen every 30 seconds (and on each navigation) so active time can be measured, sends the
 * device facts once, and signs the user out after the configured idle time.
 */
@Injectable({ providedIn: 'root' })
export class Tracker {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  /** Seconds left before sign-out, or 0 when no warning is showing. */
  readonly warning = signal(0);

  private sentDevice = false;
  private lastReport = 0;
  private soon?: ReturnType<typeof setTimeout>;

  /** Returns a function that stops tracking. */
  start(): () => void {
    // Kept from before a reload, so a tab reopened after hours is signed out. Signing in clears it.
    if (!localStorage.getItem('lastActivity')) this.touch();
    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'wheel'];
    // Once the warning is up, only its button keeps the session.
    const acted = () => {
      if (!this.warning()) this.touch();
    };
    events.forEach(e => document.addEventListener(e, acted, { passive: true, capture: true }));
    const heartbeat = setInterval(() => this.report(), 30_000);
    const idle = setInterval(() => this.checkIdle(), 1000);
    return () => {
      events.forEach(e => document.removeEventListener(e, acted, { capture: true }));
      clearInterval(heartbeat);
      clearInterval(idle);
    };
  }

  /** Shared between tabs, so working in one keeps the others signed in. */
  touch(): void {
    localStorage.setItem('lastActivity', String(Date.now()));
    this.warning.set(0);
  }

  /** Waits for the page title to be drawn; navigations close together send one report. */
  reportSoon(): void {
    clearTimeout(this.soon);
    this.soon = setTimeout(() => this.report(), 500);
  }

  async report(): Promise<void> {
    const quiet = Date.now() - this.lastActivity();
    // A hidden or untouched tab still reports, but adds no active time.
    const counting = document.visibilityState === 'visible' && quiet < 120_000;
    if (!counting && Date.now() - this.lastReport < 60_000) return;
    this.lastReport = Date.now();
    const device = this.sentDevice ? null : await this.device();
    const title = document.querySelector('header .text-lg')?.textContent?.trim() ?? null;
    this.http.post('/api/activity/ping', { route: location.pathname, title, counting, device })
      .subscribe({ next: () => (this.sentDevice = true), error: () => undefined });
  }

  private lastActivity(): number {
    return Number(localStorage.getItem('lastActivity')) || Date.now();
  }

  private checkIdle(): void {
    const minutes = this.session.me()?.idleMinutes ?? 0;
    if (!minutes) return;
    const left = Math.ceil((minutes * 60_000 - (Date.now() - this.lastActivity())) / 1000);
    if (left <= 0) {
      this.warning.set(0);
      localStorage.removeItem('lastActivity');
      this.http.post('/api/activity/idle', {}).subscribe({ next: () => this.session.clear(), error: () => this.session.clear() });
    } else {
      this.warning.set(left <= 60 ? left : 0);
    }
  }

  private async device(): Promise<Record<string, unknown>> {
    const nav = navigator as Navigator & { userAgentData?: any; deviceMemory?: number; connection?: { effectiveType?: string } };
    const facts: Record<string, unknown> = {
      screen: `${screen.width}x${screen.height} @${window.devicePixelRatio || 1}`,
      window: `${window.innerWidth}x${window.innerHeight}`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      language: nav.language,
      platform: nav.userAgentData?.platform ?? nav.platform,
      processors: nav.hardwareConcurrency,
      memory: nav.deviceMemory,
      touch: nav.maxTouchPoints,
      connection: nav.connection?.effectiveType,
    };
    try {
      const hints = await nav.userAgentData?.getHighEntropyValues(['model', 'platformVersion']);
      facts['model'] = hints?.model;
      facts['platformVersion'] = hints?.platformVersion;
    } catch {
      // The browser does not offer hints.
    }
    return facts;
  }
}
