import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';

@Component({
  imports: [FormsModule],
  template: `
    <h1 class="text-2xl font-bold">My profile</h1>
    <p class="mb-4 text-slate-500">{{ session.me()?.email }}</p>
    @if (session.me()?.impersonating) {
      <div class="error">You are signed in as another user. Profile and password changes are switched off.</div>
    } @else {
      <div class="grid max-w-4xl items-start gap-4 md:grid-cols-2">
        <form class="card space-y-3" (ngSubmit)="saveProfile()">
          <h2 class="font-semibold">Details</h2>
          <label class="block"><span class="label">Full name</span><input class="input" name="fullName" [(ngModel)]="fullName" required /></label>
          <label class="block"><span class="label">Username (you can sign in with it)</span>
            <input class="input" name="username" [(ngModel)]="username" autocomplete="off" /></label>
          <button class="btn">Save details</button>
        </form>
        <form class="card space-y-3" #form="ngForm" (ngSubmit)="changePassword(form)">
          <h2 class="font-semibold">Change password</h2>
          <label class="block"><span class="label">Current password</span>
            <input class="input" type="password" name="currentPassword" ngModel required autocomplete="current-password" /></label>
          <label class="block"><span class="label">New password (10+ characters)</span>
            <input class="input" type="password" name="newPassword" ngModel required minlength="10" autocomplete="new-password" /></label>
          <label class="block"><span class="label">Repeat new password</span>
            <input class="input" type="password" name="repeat" ngModel required autocomplete="new-password" /></label>
          <button class="btn">Change password</button>
        </form>
      </div>
    }
  `,
})
export class Profile {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  fullName = this.session.me()?.fullName ?? '';
  username = this.session.me()?.username ?? '';

  async saveProfile(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/auth/profile', { fullName: this.fullName, username: this.username }));
      await this.session.load();
      this.toast.success('Profile saved');
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async changePassword(form: NgForm): Promise<void> {
    const { currentPassword, newPassword, repeat } = form.value;
    if (newPassword !== repeat) {
      this.toast.error('The new passwords do not match');
      return;
    }
    try {
      await firstValueFrom(this.http.post('/api/auth/password', { currentPassword, newPassword }));
      form.resetForm();
      this.toast.success('Password changed. Other devices were signed out.');
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
