import { Component, computed, input } from '@angular/core';

const PATHS: Record<string, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  leaf: 'M5 21c0-9 5-15 15-16 0 10-6 15-15 16zM5 21c2-5 5-8 9-10',
  building: 'M4 21V4a1 1 0 011-1h9a1 1 0 011 1v17M15 9h4a1 1 0 011 1v11M2 21h20M8 7h3M8 11h3M8 15h3',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M4.9 4.9L7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  search: 'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.3-4.3',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  moon: 'M21 13A9 9 0 1111 3a7 7 0 0010 10z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3a4 4 0 010 8M19 15c2 1 3 3 3 6',
  logout: 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9',
  key: 'M8 19a4 4 0 100-8 4 4 0 000 8zM11 12l9-9M17 6l3 3M14 9l2 2',
  plus: 'M12 5v14M5 12h14',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  columns: 'M4 4h16v16H4zM10 4v16M15 4v16',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  x: 'M6 6l12 12M18 6L6 18',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  power: 'M12 3v9M6.5 6.5a8 8 0 1011 0',
  enter: 'M14 3h5a2 2 0 012 2v14a2 2 0 01-2 2h-5M10 17l5-5-5-5M15 12H3',
  alert: 'M12 3l10 18H2zM12 10v4M12 18h.01',
  check: 'M5 12l5 5L20 7',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  hash: 'M9 4L7 20M17 4l-2 16M4 9h16M4 15h16',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  palette: 'M12 3a9 9 0 100 18c1.5 0 2-1 1.500-2.200-.600-1.400.4-2.800 2-2.800H18a3 3 0 003-3c0-5.500-4-10-9-10zM7.500 11h.01M10 7h.01M15 7h.01',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 118 0v4',
  ban: 'M12 21a9 9 0 100-18 9 9 0 000 18zM5.6 5.6l12.8 12.8',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  cart: 'M3 4h2l2.5 11h10L20 7H6M9 20h.01M17 20h.01',
  truck: 'M3 6h11v10H3zM14 9h4l3 4v3h-7M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
  briefcase: 'M3 8h18v12H3zM9 8V5h6v3M3 13h18',
  cash: 'M3 6h18v12H3zM12 15a3 3 0 100-6 3 3 0 000 6zM6 9h.01M18 15h.01',
  bell: 'M6 9a6 6 0 1112 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 004 0',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  folder: 'M3 6h6l2 2h10v11H3z',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2',
  book: 'M4 5a2 2 0 012-2h13v15H6a2 2 0 00-2 2zM4 20a2 2 0 002 2h13v-4M8 7h7',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3',
  print: 'M7 9V3h10v6M7 18H4v-7h16v7h-3M7 14h10v7H7z',
};

/** Icon names are stored with the menu in the database. */
@Component({
  selector: 'app-icon',
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true" class="h-full w-full"><path [attr.d]="path()" /></svg>`,
  host: { class: 'inline-block h-4 w-4 shrink-0' },
})
export class Icon {
  readonly name = input.required<string>();
  readonly path = computed(() => PATHS[this.name()] ?? PATHS['list']);
}
