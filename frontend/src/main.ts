import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { searchableSelects } from './app/shared/searchable-select';

searchableSelects();
bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
