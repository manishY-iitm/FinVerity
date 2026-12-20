import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import {
  ReconcileResponse,
  ReconciliationResult,
  ReconciliationStatus,
} from './types/contract';
import {
  API_BASE_URL,
  checkHealth,
  reconcileDemo,
  reconcileFiles,
} from './lib/api';
import { downloadCsv } from './lib/csv';
import { isMsmeOverdue } from './lib/format';
import { Header } from './components/Header';
import { DashboardHero } from './components/DashboardHero';
import { KpiCards } from './components/KpiCards';
import { BreakdownChart } from './components/BreakdownChart';
import { FilterToolbar } from './components/FilterToolbar';
import { ReconciliationTable } from './components/ReconciliationTable';
import { ProofDrawer } from './components/ProofDrawer';
import { UploadModal } from './components/UploadModal';
import { EmptyState } from './components/EmptyState';

function LoadingBatch() {
  return (
    <section className="dashboard-panel batch-loading" role="status">
      <Loader2 size={21} className="animate-spin" aria-hidden="true" />
      <span>Reconciling invoices and bank credits…</span>
    </section>
  );
}

export default function App() {
  const [healthStatus, setHealthStatus] = useState<'checking' | 'live' | 'offline'>('checking');
  const [data, setData] = useState<ReconcileResponse | null>(null);
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [selectedStatus, setSelectedStatus] = useState<ReconciliationStatus | 'ALL'>('ALL');
  const [msmeOnly, setMsmeOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<ReconciliationResult | null>(null);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const ledgerRef = useRef<HTMLElement>(null);
  const hasOpenDialog = isUploadModalOpen || selectedRecord !== null;

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference) and (any-pointer: fine)');
    let lenis: Lenis | undefined;

    const syncScrollPreference = () => {
      lenis?.destroy();
      lenis = motion.matches ? new Lenis({ autoRaf: true, syncTouch: false, lerp: 0.16 }) : undefined;
    };

    syncScrollPreference();
    motion.addEventListener('change', syncScrollPreference);
    return () => {
      motion.removeEventListener('change', syncScrollPreference);
      lenis?.destroy();
    };
  }, []);

  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!hasOpenDialog || !workspace) return;

    const previousFocus = document.activeElement;
    const previousOverflow = document.documentElement.style.overflow;
    workspace.inert = true;
    document.documentElement.style.overflow = 'hidden';
    document.querySelector<HTMLElement>('[data-dialog-focus]')?.focus({ preventScroll: true });

    return () => {
      workspace.inert = false;
      document.documentElement.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [hasOpenDialog]);

  const refreshHealth = useCallback(async () => {
    setHealthStatus('checking');
    const ok = await checkHealth();
    setHealthStatus(ok ? 'live' : 'offline');
    return ok;
  }, []);

  useEffect(() => {
    void refreshHealth();
    const timer = window.setInterval(() => {
      void checkHealth().then((ok) => setHealthStatus(ok ? 'live' : 'offline'));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [refreshHealth]);

  const showSuccess = useCallback((message: string) => {
    setBannerSuccess(message);
    window.setTimeout(() => {
      setBannerSuccess((prev) => (prev === message ? null : prev));
    }, 4000);
  }, []);

  const applyReconcileResponse = useCallback(
    (response: ReconcileResponse, label: string) => {
      setData(response);
      setBatchLabel(label);
      setHealthStatus('live');
      setSelectedStatus('ALL');
      setMsmeOnly(false);
      setSearchQuery('');
      setSelectedRecord(null);
      setBannerError(null);
      showSuccess(`${label}: reconciled ${response.results.length} records.`);
    },
    [showSuccess]
  );

  const handleLoadDemo = useCallback(async () => {
    setIsLoadingDemo(true);
    setBannerError(null);
    try {
      const response = await reconcileDemo();
      applyReconcileResponse(response, 'Demo Batch');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load demo batch.';
      setBannerError(msg);
      if (msg.includes('Unable to reach')) {
        setHealthStatus('offline');
      }
    } finally {
      setIsLoadingDemo(false);
    }
  }, [applyReconcileResponse]);

  const handleUploadSubmit = useCallback(
    async (invoicesFile: File, bankFile: File) => {
      setIsUploading(true);
      setUploadError(null);
      setBannerError(null);
      try {
        const response = await reconcileFiles(invoicesFile, bankFile);
        applyReconcileResponse(response, `${invoicesFile.name} + ${bankFile.name}`);
        setIsUploadModalOpen(false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'File reconciliation failed.';
        setUploadError(msg);
        if (msg.includes('Unable to reach')) {
          setHealthStatus('offline');
        }
      } finally {
        setIsUploading(false);
      }
    },
    [applyReconcileResponse]
  );

  const results = data?.results ?? [];

  const msmeCount = useMemo(
    () => results.filter((row) => isMsmeOverdue(row.days_overdue)).length,
    [results]
  );

  const amountByStatus = useMemo(() => {
    const totals: Partial<Record<ReconciliationStatus, number>> = {};
    for (const row of results) {
      const amt = row.amount_expected > 0 ? row.amount_expected : row.amount_received;
      totals[row.status] = (totals[row.status] ?? 0) + amt;
    }
    return totals;
  }, [results]);

  const filteredRows = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return results.filter((row) => {
      if (selectedStatus !== 'ALL' && row.status !== selectedStatus) {
        return false;
      }
      if (msmeOnly && !isMsmeOverdue(row.days_overdue)) {
        return false;
      }
      if (!needle) return true;
      const haystack = [
        row.result_id,
        row.buyer_name ?? '',
        row.gstin ?? '',
        row.utr ?? '',
        row.txn_id ?? '',
        row.narration ?? '',
        row.reason_short,
        row.status,
        ...row.invoice_ids,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [results, selectedStatus, msmeOnly, searchQuery]);

  const hasActiveFilters =
    selectedStatus !== 'ALL' || msmeOnly || searchQuery.trim().length > 0;

  const handleClearFilters = () => {
    setSelectedStatus('ALL');
    setMsmeOnly(false);
    setSearchQuery('');
  };

  return (
    <>
      <div className="dashboard-app" ref={workspaceRef}>
        <Header
          healthStatus={healthStatus}
          onRefreshHealth={() => void refreshHealth()}
          hasData={Boolean(data)}
        />
        <main id="overview" className="dashboard-main">
          <DashboardHero
            batchLabel={batchLabel}
            busy={isLoadingDemo || isUploading}
            isLoadingDemo={isLoadingDemo}
            onLoadDemo={() => void handleLoadDemo()}
            onOpenUpload={() => {
              setUploadError(null);
              setIsUploadModalOpen(true);
            }}
          />
          {healthStatus === 'offline' && (
            <div role="status" className="connection-banner">
              <AlertCircle size={17} aria-hidden="true" />
              <p><strong>Backend offline.</strong> Start the API at <code>{API_BASE_URL}</code> to run a batch.</p>
              <button type="button" onClick={() => void refreshHealth()}>Retry</button>
            </div>
          )}
          {bannerError && (
            <div role="alert" className="batch-notice batch-error">
              <AlertCircle size={17} aria-hidden="true" />
              <span>{bannerError}</span>
              <button type="button" onClick={() => setBannerError(null)} aria-label="Dismiss error">
                <X size={16} />
              </button>
            </div>
          )}
          {bannerSuccess && (
            <div role="status" className="batch-notice batch-success">
              <CheckCircle2 size={17} aria-hidden="true" />
              <span>{bannerSuccess}</span>
              <button type="button" onClick={() => setBannerSuccess(null)} aria-label="Dismiss notification">
                <X size={16} />
              </button>
            </div>
          )}
          {!data && isLoadingDemo ? (
            <LoadingBatch />
          ) : !data ? (
            <EmptyState />
          ) : (
            <>
              <section className="dashboard-section" aria-labelledby="batch-heading" aria-busy={isLoadingDemo}>
                <div className="section-heading">
                  <h2 id="batch-heading">Batch overview</h2>
                  <p>{results.length} reconciliation {results.length === 1 ? 'record' : 'records'}</p>
                </div>
                <KpiCards summary={data.summary} totalRows={results.length} />
                <BreakdownChart
                  summary={data.summary}
                  amountByStatus={amountByStatus}
                  selectedStatus={selectedStatus}
                  onSelectStatus={setSelectedStatus}
                  msmeCount={msmeCount}
                  onReviewOverdue={() => {
                    handleClearFilters();
                    setMsmeOnly(true);
                    ledgerRef.current?.scrollIntoView();
                    ledgerRef.current?.focus({ preventScroll: true });
                  }}
                />
              </section>

              <section id="ledger" className="dashboard-panel ledger-panel" ref={ledgerRef} tabIndex={-1} aria-labelledby="ledger-heading">
                <div className="section-heading ledger-heading">
                  <h2 id="ledger-heading">Reconciliation ledger</h2>
                  <p>Open a record to review its match details and draft a follow-up.</p>
                </div>
                <FilterToolbar
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  selectedStatus={selectedStatus}
                  onSelectStatus={setSelectedStatus}
                  breakdown={data.summary.status_breakdown}
                  totalCount={results.length}
                  filteredCount={filteredRows.length}
                  onExportCsv={() => downloadCsv(filteredRows)}
                  msmeOnly={msmeOnly}
                  onToggleMsmeOnly={() => setMsmeOnly((prev) => !prev)}
                  msmeCount={msmeCount}
                />
                <ReconciliationTable
                  rows={filteredRows}
                  selectedResultId={selectedRecord?.result_id ?? null}
                  onSelectRow={setSelectedRecord}
                  hasActiveFilters={hasActiveFilters}
                  onClearFilters={handleClearFilters}
                />
              </section>
            </>
          )}
        </main>
      </div>
      <ProofDrawer
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
      />

      <UploadModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onSubmit={handleUploadSubmit}
        isSubmitting={isUploading}
        error={uploadError}
      />
    </>
  );
}
