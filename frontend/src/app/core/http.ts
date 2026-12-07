import { HttpClient, HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { ErrorHandler, inject, Injectable, Injector } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { Session } from './session';

export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  const session = inject(Session);
  const isPublic = req.url.startsWith('/api/public/');

  const decorate = (r: HttpRequest<unknown>) => {
    const headers: Record<string, string> = { 'X-Device-Id': session.deviceId };
    const position = JSON.parse(sessionStorage.getItem('position') ?? 'null');
    if (position) {
      headers['X-Latitude'] = String(position.latitude);
      headers['X-Longitude'] = String(position.longitude);
    }
    if (!isPublic && session.tokens) {
      headers['Authorization'] = `Bearer ${session.tokens.accessToken}`;
      if (session.tenant) headers['X-Tenant-Id'] = session.tenant;
      const context = session.context;
      if (context) {
        headers['X-Company-Id'] = String(context.companyId);
        if (context.branchId) headers['X-Branch-Id'] = String(context.branchId);
      }
    }
    return r.clone({ setHeaders: headers });
  };

  return next(decorate(req)).pipe(
    catchError((e: HttpErrorResponse) => {
      if (e.status !== 401 || isPublic || !session.tokens) return throwError(() => e);
      return session.refresh().pipe(
        catchError(refreshError => {
          session.clear();
          return throwError(() => refreshError);
        }),
        switchMap(() => next(decorate(req))),
      );
    }),
  );
};

/** Sends browser errors to the system error log. */
@Injectable()
export class ReportingErrorHandler implements ErrorHandler {
  private readonly injector = inject(Injector);
  private sent = 0;

  handleError(error: unknown): void {
    console.error(error);
    if (error instanceof HttpErrorResponse || this.sent >= 20 || !this.injector.get(Session).tokens) return;
    this.sent++;
    const e = error as Error;
    this.injector
      .get(HttpClient)
      .post('/api/activity/errors', { message: String(e?.message ?? e), stack: e?.stack, route: location.pathname })
      .subscribe({ error: () => undefined });
  }
}
