import { Component, type ReactNode } from 'react';

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="dashboard-main">
        <section className="dashboard-panel workspace-empty" role="alert">
          <h1>The workspace could not be displayed</h1>
          <p>Reload to reconnect. You can reopen saved runs from the overview.</p>
          <button className="dashboard-button primary-button" type="button" onClick={() => window.location.reload()}>Reload workspace</button>
        </section>
      </main>
    );
  }
}
