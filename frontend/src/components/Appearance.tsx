import { Moon, Sun } from 'lucide-react';

export type Theme = 'dark' | 'light';

export function readTheme(): Theme {
  try { return localStorage.getItem('finverity-theme') === 'light' ? 'light' : 'dark'; }
  catch { return 'dark'; }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('finverity-theme', theme); } catch { /* Preference stays in memory. */ }
}

export function Appearance({ theme, onTheme, api }: { theme: Theme; onTheme: (theme: Theme) => void; api: string }) {
  return (
    <section className="dashboard-panel settings-panel">
      <div className="section-heading"><h2>Appearance</h2><p>Choose the display theme for this browser.</p></div>
      <div className="theme-choices" aria-label="Color theme">
        <button type="button" className="dashboard-button" aria-pressed={theme === 'dark'} onClick={() => onTheme('dark')}><Moon size={16} /> Dark</button>
        <button type="button" className="dashboard-button" aria-pressed={theme === 'light'} onClick={() => onTheme('light')}><Sun size={16} /> Light</button>
      </div>
      <div className="section-heading settings-connection"><h2>Workspace connection</h2><p>{api}</p></div>
      <a className="text-action" href="#welcome">View product introduction</a>
    </section>
  );
}
