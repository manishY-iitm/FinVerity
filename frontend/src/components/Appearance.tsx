import { ArrowUpRight, Moon, Sun } from 'lucide-react';

export type Theme = 'dark' | 'light';

export function readTheme(): Theme {
  try { return localStorage.getItem('finverity-theme') === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

function saveTheme(theme: Theme) {
  try { localStorage.setItem('finverity-theme', theme); } catch { /* Preference stays in memory. */ }
}

export function Appearance({ theme, onTheme, api }: { theme: Theme; onTheme: (theme: Theme) => void; api: string }) {
  return (
    <section className="dashboard-panel workspace-workbench" aria-labelledby="settings-appearance">
      <header className="panel-heading">
        <div><h2 id="settings-appearance">Appearance</h2><p>Choose the display theme for this browser.</p></div>
      </header>
      <div className="workspace-split settings-workspace">
        <div className="settings-preferences">
          <h3>Color theme</h3>
          <div className="theme-choices" role="group" aria-label="Color theme">
            <button type="button" className="dashboard-button" aria-pressed={theme === 'dark'} onClick={() => { saveTheme('dark'); onTheme('dark'); }}><Moon size={17} aria-hidden="true" /> Dark</button>
            <button type="button" className="dashboard-button" aria-pressed={theme === 'light'} onClick={() => { saveTheme('light'); onTheme('light'); }}><Sun size={17} aria-hidden="true" /> Light</button>
          </div>
        </div>
        <section className="workspace-inline-evidence" aria-labelledby="settings-connection">
          <div className="workspace-evidence-body">
            <h3 id="settings-connection">Workspace connection</h3>
            <p className="settings-endpoint">{api}</p>
            <a className="text-action" href="#welcome">View product introduction <ArrowUpRight size={15} aria-hidden="true" /></a>
          </div>
        </section>
      </div>
    </section>
  );
}
