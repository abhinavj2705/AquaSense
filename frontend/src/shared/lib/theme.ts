export type Theme = 'light' | 'dark';
const KEY = 'aquasense.theme';

export function applyTheme(theme: Theme = localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'): Theme {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(KEY, theme);
  return theme;
}
