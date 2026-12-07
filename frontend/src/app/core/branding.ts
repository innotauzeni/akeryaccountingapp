/** Applies the organisation's look to the whole application. Used on load and for the live preview. */
export function applyBranding(s: Record<string, string>): void {
  const root = document.documentElement;
  const set = (name: string, value: string | undefined) => {
    if (value) root.style.setProperty(name, value);
  };
  set('--primary', s['theme.primary']);
  set('--accent', s['theme.accent']);
  set('--button-text', s['theme.buttonText']);
  set('--sidebar', s['theme.sidebar']);
  set('--sidebar-end', s['theme.sidebarEnd']);
  set('--sidebar-text', s['theme.sidebarText']);
  set('--table-head', s['theme.tableHeader']);
  set('--button-radius', s['theme.buttonRadius'] ? `${s['theme.buttonRadius']}px` : undefined);
  set('--card-radius', s['theme.cardRadius'] ? `${s['theme.cardRadius']}px` : undefined);
  set('--sidebar-width', s['layout.sidebarWidth'] ? `${s['layout.sidebarWidth']}px` : undefined);
  set('--font-sans', FONTS[s['theme.font']] ?? FONTS['inter']);
  root.style.fontSize = s['theme.fontSize'] ? `${s['theme.fontSize']}px` : '';
  root.classList.toggle('compact', s['theme.density'] === 'compact');
  root.classList.toggle('solid-buttons', s['theme.buttonStyle'] === 'solid');
  if (s['brand.name']) document.title = s['brand.name'];

  const icon = document.querySelector<HTMLLinkElement>('link[rel=icon]');
  if (icon) icon.href = s['brand.favicon'] || 'favicon.ico';
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')?.setAttribute('content', s['theme.primary'] || '#0b2a66');
}

const FONTS: Record<string, string> = {
  inter: 'Inter, "Segoe UI", system-ui, sans-serif',
  system: 'system-ui, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  rounded: '"Nunito", "Trebuchet MS", "Segoe UI", sans-serif',
};
