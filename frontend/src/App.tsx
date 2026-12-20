import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { AlertCircle, ArrowRight, CheckCircle2, Download, FlaskConical, LoaderCircle, Plus, X } from 'lucide-react';
import { API_BASE_URL, getRunExportCsv } from './lib/api';
import { runsWithinPeriod, type RunPeriod } from './lib/overview';
import { downloadCsv, saveCsv } from './lib/csv';
import { formatDate, isMsmeOverdue } from './lib/format';
import { useAllocationLedger } from './lib/useAllocationLedger';
import { messageFor, useWorkspace } from './lib/useWorkspace';
import type { LedgerRecord, WorkspacePage } from './lib/workspace';
import { Header, readWorkspacePage, WorkspaceSidebar } from './components/Header';
import { BreakdownChart } from './components/BreakdownChart';
import { KpiCards } from './components/KpiCards';
import { InvoiceRegister } from './components/InvoiceRegister';
import { LedgerWorkspace } from './components/LedgerWorkspace';
import { FollowUpWorkspace } from './components/FollowUpWorkspace';
import { AllocationInvoices } from './components/AllocationInvoices';
import { AllocationOverview } from './components/AllocationOverview';
import { AllocationWorkspace } from './components/AllocationWorkspace';
import { InvestigationWorkspace } from './components/InvestigationWorkspace';
import { LedgerAnalytics, RunAnalytics } from './components/Reports';
import { Appearance, applyTheme, readTheme } from './components/Appearance';
import { ReconciliationTour, hasSeenTour } from './components/ReconciliationTour';
import { Welcome } from './components/Welcome';
import { WorkspaceBackdrop } from './components/WorkspaceBackdrop';
import { WorkspaceSearch, type SearchResult } from './components/WorkspaceSearch';
import { RunInsights } from './components/RunInsights';
import { AuditPanel } from './components/AuditPanel';
import { ProofDrawer } from './components/ProofDrawer';
import { UploadForm, UploadModal } from './components/UploadModal';
import { EmptyPanel, LoadingPanel, PageHeading, RunHistory, SourceDocuments } from './components/WorkspacePanels';
import type { ReconciliationStatus } from './types/contract';

const pages: Record<WorkspacePage, { title: string; description: string }> = {
  overview: { title: 'Reconciliation overview', description: 'Track payment matches and prioritize exceptions across reconciliation runs.' },
  invoices: { title: 'Invoice management', description: 'Find invoices and inspect the payment evidence from the active run.' },
  bank: { title: 'Bank statements', description: 'Upload a bank statement and its invoice register to reconcile payments.' },
  reconciliation: { title: 'Payment reconciliation', description: 'Explore matched and unmatched transactions and inspect how each result was calculated.' },
  exceptions: { title: 'Discrepancies', description: 'Review short payments, missing invoices and overdue balances.' },
  'follow-ups': { title: 'Follow-up messages', description: 'Draft email or WhatsApp messages using a reconciliation record.' },
  reports: { title: 'Reports & analytics', description: 'Compare invoiced, received and at-risk amounts for the active run.' },
  settings: { title: 'Settings', description: 'Manage this browser’s preferences and view the active connection.' },
  welcome: { title: 'FinVerity', description: '' },
  audit: { title: 'Activity history', description: 'Trace source documents, review decisions, draft creation and exports.' },
};

export default function App() {
  const [page, setPage] = useState(readWorkspacePage);
  const workspace = useWorkspace(page !== 'welcome');
  const { batch, operation, notice, health, mode, runs, audit } = workspace;
  const [route, setRoute] = useState(window.location.hash);
  const [tourOpen, setTourOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [theme, setTheme] = useState(readTheme);
  const [period, setPeriod] = useState<RunPeriod>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  useLayoutEffect(() => { applyTheme(theme); }, [theme]);
  const frame = useRef<HTMLDivElement>(null);

  const openedLatest = useRef(false);
  useEffect(() => {
    const usesRun = page !== 'welcome' && page !== 'bank' && page !== 'settings';
    if (openedLatest.current || !usesRun || batch || operation || !runs.length || uploadOpen) return;
    openedLatest.current = true;
    void workspace.selectRun(runs[0].run_id);
  }, [page, batch, operation, runs, workspace, uploadOpen]);

  const currentRun = batch?.run;
  const allocation = useAllocationLedger(page === 'welcome' ? undefined : currentRun?.run_id, () => {
    workspace.setNotice('Settlement decision saved.');
    workspace.refreshAudit();
  });
  const allocationData = allocation.snapshot?.state === 'ready' ? allocation.snapshot.data : null;
  const waitingForLedger = currentRun && !allocationData && allocation.snapshot?.state !== 'legacy';
  const blockedAllocation = waitingForLedger ? (
    allocation.snapshot?.state === 'error' ? (
      <div className="inline-message" role="alert">
        <span>{allocation.snapshot.message}</span>
        <button type="button" className="text-action" onClick={allocation.refresh}>Retry ledger</button>
      </div>
    ) : <LoadingPanel>Loading allocation balances and evidence…</LoadingPanel>
  ) : null;
  const selectedRecord = batch?.results.find(({ result_id }) => selectedResultId === result_id) ?? null;
  const hasDialog = uploadOpen || selectedRecord !== null;
  const busy = operation !== null;
  const query = new URLSearchParams(route.split('?')[1]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!hasDialog && !tourOpen && page !== 'welcome') setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [hasDialog, page, tourOpen]);


  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference) and (any-pointer: fine)');
    let lenis: Lenis | undefined;
    const configure = () => {
      lenis?.destroy();
      lenis = motion.matches ? new Lenis({ autoRaf: true, syncTouch: false, lerp: 0.2 }) : undefined;
    };
    configure();
    motion.addEventListener('change', configure);
    return () => {
      motion.removeEventListener('change', configure);
      lenis?.destroy();
    };
  }, []);

  useEffect(() => {
    const onNavigate = () => {
      setRoute(window.location.hash);
      const destination = readWorkspacePage();
      setPage(destination);
      if (destination !== 'bank') setTourOpen(false);
      setSelectedResultId(null);
      setSearchOpen(false);
      requestAnimationFrame(() => {
        window.scrollTo(0, 0);
        document.getElementById('page-title')?.focus({ preventScroll: true });
      });
    };
    window.addEventListener('hashchange', onNavigate);
    return () => window.removeEventListener('hashchange', onNavigate);
  }, []);

  useEffect(() => {
    const shell = frame.current;
    if (!shell || !hasDialog) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.documentElement.style.overflow;
    shell.inert = true;
    document.documentElement.style.overflow = 'hidden';
    document.querySelector<HTMLElement>('[data-dialog-focus]')?.focus({ preventScroll: true });
    return () => {
      shell.inert = false;
      document.documentElement.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected && !previousFocus.matches(':disabled')) {
        previousFocus.focus({ preventScroll: true });
      } else {
        document.getElementById('page-title')?.focus({ preventScroll: true });
      }
    };
  }, [hasDialog]);

  const openRecord = (record: LedgerRecord) => setSelectedResultId(record.result_id);
  function startUpload() {
    workspace.clearUploadError();
    setUploadOpen(true);
  }

  async function selectRun(id: string) {
    if (!id || id === currentRun?.run_id) return;
    openedLatest.current = true;
    if (await workspace.selectRun(id)) setSelectedResultId(null);
  }

  async function exportRecords(records: LedgerRecord[], complete: boolean) {
    if (exporting) return;
    setExporting(true);
    workspace.setError(null);
    try {
      if (complete && currentRun) {
        const file = await getRunExportCsv(currentRun.run_id, Boolean(allocationData));
        saveCsv(file, `finverity-${currentRun.as_of_date}.csv`);
        workspace.refreshAudit();
      } else {
        downloadCsv(records);
      }
      workspace.setNotice('CSV exported.');
    } catch (failure) {
      workspace.setError(messageFor(failure, 'Could not export reconciliation records.'));
    } finally {
      setExporting(false);
    }
  }

  const upload = {
    onSubmit: async (...args: Parameters<typeof workspace.upload>) => {
      openedLatest.current = true;
      const ok = await workspace.upload(...args);
      if (ok) {
        setUploadOpen(false);
        setSelectedResultId(null);
        window.location.hash = 'reconciliation';
      }
      return ok;
    },
    isSubmitting: operation === 'upload',
    disabled: busy,
    supportsExcel: mode === 'v2',
    error: workspace.uploadError,
    onFileChange: workspace.clearUploadError,
  };

  const filteredRuns = runsWithinPeriod(runs, period);
  const runHistory = {
    runs: filteredRuns,
    selected: currentRun?.run_id,
    onSelect: (id: string) => void selectRun(id),
    isBusy: busy,
    isLoading: workspace.historyLoading,
    error: workspace.historyError,
    onRetry: () => void workspace.refreshHealth(),
    legacy: mode === 'v1',
  };

  const viewKey = currentRun?.run_id ?? batch?.label;
  const amountByStatus: Partial<Record<ReconciliationStatus, number>> = {};
  for (const row of batch?.results ?? []) {
    amountByStatus[row.status] = (amountByStatus[row.status] ?? 0) + (row.amount_expected > 0 ? row.amount_expected : row.amount_received);
  }
  const msmeCount = batch?.results.filter(({ days_overdue }) => isMsmeOverdue(days_overdue)).length ?? 0;
  const empty = workspace.historyLoading
    ? <LoadingPanel>Loading saved runs…</LoadingPanel>
    : !operation && (
      <EmptyPanel
        title={runs.length ? 'Choose a reconciliation run' : 'Start a reconciliation run'}
        action={runs.length ? undefined : <a className="dashboard-button primary-button" href="#bank">Upload files <ArrowRight size={15} /></a>}
      >
        {runs.length ? 'Select a saved run above to see its records.' : 'Upload an invoice register and bank statement to see records here.'}
      </EmptyPanel>
    );

  const searchResults: SearchResult[] = Object.entries(pages)
    .filter(([key]) => key !== 'welcome')
    .map(([key, value]) => ({ title: value.title, detail: 'Workspace', href: `#${key}` }));
  const invoiceResults = allocationData?.records.invoices ?? batch?.results.flatMap((row) =>
    row.invoice_ids.map((invoice_id) => ({ invoice_id, buyer_name: row.buyer_name }))) ?? [];
  for (const row of new Map(invoiceResults.map((item) => [item.invoice_id, item])).values()) {
    searchResults.push({ title: row.invoice_id, detail: row.buyer_name ?? 'Invoice', href: `#invoices?invoice=${encodeURIComponent(row.invoice_id)}` });
  }
  for (const row of allocationData?.records.bank_transactions ?? []) {
    searchResults.push({ title: row.txn_id, detail: [row.utr, row.narration].filter(Boolean).join(' · '), href: `#reconciliation?q=${encodeURIComponent(row.txn_id)}` });
  }

  if (page === 'welcome') return <Welcome onStart={() => setTourOpen(!hasSeenTour())} />;

  return (
    <>
      <div className="workspace-shell" data-page={page} ref={frame}>
        <button className="workspace-skip" type="button" onClick={() => document.getElementById('page-title')?.focus()}>Skip to content</button>
        <WorkspaceBackdrop />
        <WorkspaceSidebar page={page} />
        <div className="workspace-body">
          <Header page={page} health={health} onRefresh={() => void workspace.refreshHealth()} onSearch={() => setSearchOpen(true)} period={period} onPeriod={setPeriod} onNew={startUpload} busy={busy} />
          <main className="dashboard-main">
            <PageHeading
              {...pages[page]}
              actions={page === 'overview' ? (
                <>
                  <button className="dashboard-button" type="button" disabled={busy} onClick={() => void workspace.loadDemo()}>
                    {operation === 'demo' ? <LoaderCircle size={16} className="animate-spin" /> : <FlaskConical size={16} />} {operation === 'demo' ? 'Loading demo…' : 'Load demo'}
                  </button>
                  <button className="dashboard-button primary-button" type="button" disabled={busy} onClick={startUpload}><Plus size={17} /> New run</button>
                </>
              ) : page === 'reports' && batch && !waitingForLedger ? (
                <button className="dashboard-button primary-button" type="button" onClick={() => void exportRecords(batch.results, true)} disabled={exporting || (!allocationData && !batch.results.length)}>
                  <Download size={16} /> {exporting ? 'Exporting…' : 'Export run CSV'}
                </button>
              ) : undefined}
            />

            {(page === 'overview' || page === 'reports') && (
              <label className="mobile-run-period">Saved run dates
                <select value={period} onChange={(event) => setPeriod(event.target.value as RunPeriod)}>
                  <option value="all">All run dates</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last year</option>
                </select>
              </label>
            )}

            {page !== 'settings' && (batch || runs.length > 0) && (
              <div className="run-context">
                <div className="run-context-label">
                  {batch && <span className="run-context-caption">Active run</span>}
                  <strong>{batch?.label ?? 'Choose a saved run'}</strong>
                  {batch && (
                    <span className="run-context-meta">
                      {batch.source === 'demo' ? 'Demo data' : 'File upload'}
                      {currentRun && <> · <time dateTime={currentRun.as_of_date}>{formatDate(currentRun.as_of_date)}</time></>}
                    </span>
                  )}
                  {batch && !currentRun && <span className="source-badge">Session only</span>}
                </div>
                {runs.length > 0 && (
                  <select aria-label="Switch reconciliation run" value={currentRun?.run_id ?? ''} disabled={busy} onChange={(event) => void selectRun(event.target.value)}>
                    <option value="" disabled>Choose a saved run</option>
                    {currentRun && !runs.some(({ run_id }) => run_id === currentRun.run_id) && <option value={currentRun.run_id}>{currentRun.label}</option>}
                    {runs.map(({ run_id, label, as_of_date }) => <option key={run_id} value={run_id}>{label} · {formatDate(as_of_date)}</option>)}
                  </select>
                )}
              </div>
            )}

            {health === 'offline' && (
              <div className="connection-banner" role="status">
                <AlertCircle size={17} aria-hidden="true" /><p><strong>API offline.</strong> Connect to {API_BASE_URL} to run reconciliation and load saved data.</p>
                <button type="button" onClick={() => void workspace.refreshHealth()}>Retry</button>
              </div>
            )}
            {workspace.error && (
              <div className="batch-notice batch-error" role="alert">
                <AlertCircle size={17} aria-hidden="true" /><span>{workspace.error}</span>
                <button type="button" onClick={() => workspace.setError(null)} aria-label="Dismiss error"><X size={16} /></button>
              </div>
            )}
            {notice && (
              <div className="batch-notice batch-success" role="status">
                <CheckCircle2 size={17} aria-hidden="true" /><span>{notice}</span>
                <button type="button" onClick={() => workspace.setNotice(null)} aria-label="Dismiss notification"><X size={16} /></button>
              </div>
            )}

            {operation === 'open' && <LoadingPanel>Opening saved run…</LoadingPanel>}
            {operation === 'demo' && <LoadingPanel>Reconciling the demo files…</LoadingPanel>}

            {page === 'overview' && (
              <>
                {blockedAllocation ?? (allocationData ? <AllocationOverview key={viewKey} ledger={allocationData.ledger} records={allocationData.records} /> : batch ? (
                  <>
                    <KpiCards summary={batch.summary} totalRows={batch.results.length} />
                    <BreakdownChart
                      summary={batch.summary}
                      amountByStatus={amountByStatus}
                      onSelectStatus={(status) => { window.location.hash = `reconciliation?status=${status}`; }}
                      msmeCount={msmeCount}
                      onReviewOverdue={() => { window.location.hash = 'exceptions?scope=overdue'; }}
                    />
                    <div className="overview-link-row"><a className="text-action" href="#reconciliation">Open reconciliation ledger <ArrowRight size={16} /></a><a className="text-action" href="#exceptions">Review exceptions <ArrowRight size={16} /></a></div>
                  </>
                ) : !busy && (
                  <EmptyPanel title="Start your first reconciliation" action={<a className="text-action" href="#bank">Open bank statement upload <ArrowRight size={15} /></a>}>
                    Add an invoice register and matching bank statement, or load the demo to explore a synthetic run.
                  </EmptyPanel>
                ))}
                <RunInsights runs={filteredRuns} events={audit?.events ?? []} />
                <RunHistory {...runHistory} compact />
              </>
            )}

            {page === 'settings' && <Appearance theme={theme} onTheme={setTheme} api={API_BASE_URL} />}

            {page === 'bank' && (
              <>
                <section className="dashboard-panel workspace-workbench" aria-labelledby="bank-upload-title">
                  <header className="panel-heading"><div><h2 id="bank-upload-title">Upload reconciliation files</h2><p>Use files that cover the same reconciliation period.</p></div>
                    <button type="button" className="text-action" onClick={() => setTourOpen(true)}>Watch demo <ArrowRight size={15} /></button>
                  </header>
                  {tourOpen && <ReconciliationTour onFinish={() => setTourOpen(false)} />}
                  <UploadForm {...upload} workspace />
                </section>
                {batch && <SourceDocuments title="Bank statement sources" documents={batch.documents.filter(({ doc_type }) => doc_type === 'BANK_STATEMENT')} />}
              </>
            )}

            {page === 'invoices' && (blockedAllocation ?? (batch ? (
              allocationData ? <AllocationInvoices key={`${viewKey}:${route}`} data={allocationData} documents={batch.documents} initialInvoice={query.get('invoice')} asOfDate={currentRun?.as_of_date} />
                : <InvoiceRegister key={`${viewKey}:${route}`} records={batch.results} documents={batch.documents} onOpen={openRecord} initialQuery={query.get('invoice')} />
            ) : empty))}

            {(page === 'reconciliation' || page === 'exceptions') && (blockedAllocation ?? (batch ? (allocationData ? (
              page === 'reconciliation' ? (
                <AllocationWorkspace key={`${viewKey}:${route}`} data={allocationData} documents={batch.documents} initial={query.get('scope')} initialQuery={query.get('q')} onReview={allocation.review} onReload={allocation.refresh} />
              ) : <InvestigationWorkspace key={`${viewKey}:${route}`} investigation={allocationData.investigation} data={allocationData} documents={batch.documents} initial={query.get('scope')} initialRecord={query.get('record')} />
            ) : (
              <LedgerWorkspace
                key={`${viewKey}:${route}`}
                records={batch.results}
                exceptions={page === 'exceptions'}
                preset={query}
                savedRun={Boolean(currentRun)}
                selectedResultId={selectedResultId}
                onSelect={openRecord}
                onExport={exportRecords}
                exportBusy={exporting}
              />
            )) : empty))}

            {page === 'follow-ups' && (batch ? (
              <FollowUpWorkspace key={`${viewKey}:${route}`} records={batch.results} initialRecord={query.get('record')} onDraftSaved={workspace.refreshAudit} />
            ) : empty)}

            {page === 'reports' && (
              <>
                {blockedAllocation ?? (allocationData ? <LedgerAnalytics ledger={allocationData.ledger} /> : batch ? <RunAnalytics summary={batch.summary} /> : empty)}
                <RunHistory {...runHistory} />
              </>
            )}

            {page === 'audit' && (
              !batch ? empty : !currentRun ? (
                <EmptyPanel title="No saved audit trail">This is a session-only run. Saved audit events and source files require the v2 backend.</EmptyPanel>
              ) : !audit ? (
                <LoadingPanel>Loading audit events…</LoadingPanel>
              ) : (
                <>
                  {audit.error && <div className="inline-message" role="alert"><span>{audit.error}</span><button type="button" className="text-action" onClick={workspace.refreshAudit}>Retry</button></div>}
                  <AuditPanel documents={batch.documents} events={audit.events} eventsUnavailable={Boolean(audit.error)} />
                </>
              )
            )}
          </main>
        </div>
      </div>
      <ProofDrawer key={selectedRecord?.result_id ?? 'closed'} record={selectedRecord} onClose={() => setSelectedResultId(null)} onReviewUpdated={workspace.applyReview} onDraftSaved={workspace.refreshAudit} />
      {searchOpen && <WorkspaceSearch results={searchResults} onClose={() => setSearchOpen(false)} />}
      <UploadModal {...upload} isOpen={uploadOpen} onClose={() => setUploadOpen(false)} />
    </>
  );
}
