import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from './icon';

/** Title card of a full-page form, with the way back to its list. */
@Component({
  selector: 'app-form-head',
  imports: [Icon, RouterLink],
  template: `
    <div class="page-head">
      <app-icon [name]="icon()" class="!h-8 !w-8 text-indigo-500" />
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">{{ title() }}</h1>
        <p class="text-slate-500">{{ subtitle() }}</p>
      </div>
      <a [routerLink]="back()" class="btn-light">← {{ backLabel() }}</a>
    </div>
  `,
})
export class FormHead {
  readonly icon = input('list');
  readonly title = input.required<string>();
  readonly subtitle = input('');
  readonly back = input('/dashboard');
  readonly backLabel = input('Back');
}
