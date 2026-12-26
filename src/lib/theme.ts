export type Theme = 'dark' | 'light' | 'system';

/** A cookie rather than local storage, so the server already draws the first frame in the right colours. */
export const THEME_COOKIE = 'diaz_theme';

export const THEME_COLORS = { dark: '#0b0d10', light: '#f6f5f2' } as const;

export function readTheme(value: string | undefined): Theme {
  return value === 'light' || value === 'system' ? value : 'dark';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}
