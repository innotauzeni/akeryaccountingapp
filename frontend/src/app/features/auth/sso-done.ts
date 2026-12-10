import { Component, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { message, Session } from '../../core/session';

/** Where the company's sign-in sends the browser back to: the ticket in the address is swapped once for a session. */
@Component({
  imports: [RouterLink],
  template: `
    <div class="flex min-h-screen items-center justify-center p-6">
      <div class="card w-full max-w-sm space-y-3 text-center">
        @if (failed()) {
          <h1 class="text-xl font-bold">Sign-in did not finish</h1>
          <p class="text-slate-500" role="alert">{{ failed() }}</p>
          <a class="btn" routerLink="/login">Back to sign-in</a>
        } @else {
          <h1 class="text-xl font-bold">Signing you in…</h1>
          <p class="text-slate-500">One moment.</p>
        }
      </div>
    </div>
  `,
})
export class SsoDone implements OnInit {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly failed = signal('');

  async ngOnInit(): Promise<void> {
    const ticket = new URLSearchParams(location.hash.replace(/^#/, '')).get('ticket');
    // The ticket must not stay in the address bar or the history
    history.replaceState(null, '', location.pathname);
    if (!ticket) {
      this.failed.set('That sign-in link is not valid. Start again.');
      return;
    }
    try {
      await this.session.signInWithTicket(ticket);
      await this.router.navigateByUrl(this.session.landingPage);
    } catch (e) {
      this.failed.set(message(e));
    }
  }
}
