import { useState } from 'react';
import { Icon } from '../shared/components/icons.tsx';
import { applyTheme, type Theme } from '../shared/lib/theme.ts';

export function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme as Theme);
  const dark = theme === 'dark';
  return (
    <button type="button" className="switch" role="switch" aria-checked={dark} aria-label="Dark theme"
      onClick={() => setTheme(applyTheme(dark ? 'light' : 'dark'))}>
      <span><Icon name="moon" size={12} /></span>
    </button>
  );
}
