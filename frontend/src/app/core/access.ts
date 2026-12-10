import { Directive, effect, inject, input, TemplateRef, ViewContainerRef } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Session } from './session';

/** *hasPermission="'ORG.BRANCH.CREATE'" removes the element when the user lacks the permission. */
@Directive({ selector: '[hasPermission]' })
export class HasPermission {
  readonly hasPermission = input.required<string>();

  constructor() {
    const session = inject(Session);
    const template = inject(TemplateRef);
    const view = inject(ViewContainerRef);
    effect(() => {
      view.clear();
      if (session.can(this.hasPermission())) view.createEmbeddedView(template);
    });
  }
}

export const signedIn: CanActivateFn = async (_route, state) => {
  const session = inject(Session);
  const router = inject(Router);
  if (!session.tokens) return router.parseUrl('/login');
  if (!session.me()) {
    try {
      await session.load();
    } catch {
      return router.parseUrl('/login');
    }
  }
  // The organisation requires two-step sign-in: nothing else opens until it is set up
  if (session.me()?.mustSetUpTwoStep && !state.url.startsWith('/profile')) return router.parseUrl('/profile');
  return true;
};

export const permitted: CanActivateFn = route =>
  inject(Session).can(route.data['permission']) || inject(Router).parseUrl('/dashboard');
