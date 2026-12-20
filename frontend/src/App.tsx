import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  LayoutList,
  Loader2,
  X,
} from 'lucide-react';
import {
  AuditEvent,
  DocumentRecord,
  ReconciliationResult,
  ReconciliationResultV2,
  ReconciliationStatus,
  ReconciliationSummary,
  RunDetailResponse,
  RunSummary,
} from './types/contract';
import {
  API_BASE_URL,
  checkHealth,
  createDemoRunV2,
  createUploadRunV2,
  getRunAuditV2,
  getRunExportCsvUrl,
  getRunV2,
  listRunsV2,
} from './lib/api';
import { downloadCsv } from './lib/csv';
import { isMsmeOverdue } from './lib/format';
import { Header } from './components/Header';
import { KpiCards } from './components/KpiCards';
import { BreakdownChart } from './components/BreakdownChart';
import { FilterToolbar } from './components/FilterToolbar';
import { ReconciliationTable } from './components/ReconciliationTable';
import { ProofDrawer } from './components/ProofDrawer';
import { UploadModal } from './components/UploadModal';
import { EmptyState } from './components/EmptyState';
import { AuditPanel } from './components/AuditPanel';

function LoadingSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading reconciliation data">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-3 h-7 w-36 rounded bg-slate-200" />
            <div className="mt-3 h-3 w-40 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="h-56 animate-pulse rounded-xl border border-slate-200 bg-white p-4" />
      <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Running deterministic reconciliation…
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [healthStatus, setHealthStatus] = useState<'checking' | 'live' | 'offline'>('checking');
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [summary, setSummary] = useState<ReconciliationSummary | null>(null);
  const [results, setResults] = useState<Array<ReconciliationResult | ReconciliationResultV2>>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'ledger' | 'audit'>('ledger');

  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [selectedStatus, setSelectedStatus] = useState<ReconciliationStatus | 'ALL'>('ALL');
  const [msmeOnly, setMsmeOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<
    ReconciliationResult | ReconciliationResultV2 | null
  >(null);

  const showSuccess = useCallback((message: string) => {
    setBannerSuccess(message);
    window.setTimeout(() => {
      setBannerSuccess((prev) => (prev === message ? null : prev));
    }, 4000);
  }, []);

  const refreshAudit = useCallback(async (runId: string) => {
    try {
      const events = await getRunAuditV2(runId);
      setAuditEvents(events);
    } catch {
      // Non-blocking
    }
  }, []);

  const refreshRunsList = useCallback(async () => {
    try {
      const list = await listRunsV2();
      setRuns(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const applyRunDetail = useCallback(
    async (detail: RunDetailResponse, announce?: string) => {
      setActiveRunId(detail.run.run_id);
      setSummary(detail.summary);
      setResults(detail.results);
      setDocuments(detail.documents);
      setBatchLabel(detail.run.label);
      setHealthStatus('live');
      setSelectedStatus('ALL');
      setMsmeOnly(false);
      setSearchQuery('');
      setSelectedRecord(null);
      setBannerError(null);
      if (announce) showSuccess(announce);
      await Promise.all([refreshRunsList(), refreshAudit(detail.run.run_id)]);
    },
    [refreshAudit, refreshRunsList, showSuccess]
  );

  const refreshHealth = useCallback(async () => {
    setHealthStatus('checking');
    const ok = await checkHealth();
    setHealthStatus(ok ? 'live' : 'offline');
    if (ok) {
      await refreshRunsList();
    }
    return ok;
  }, [refreshRunsList]);

  useEffect(() => {
    void refreshHealth();
    const timer = window.setInterval(() => {
      void checkHealth().then((ok) => setHealthStatus(ok ? 'live' : 'offline'));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [refreshHealth]);

  const handleLoadDemo = useCallback(async () => {
    setIsLoadingDemo(true);
    setBannerError(null);
    try {
      const detail = await createDemoRunV2();
      await applyRunDetail(
        detail,
        `Saved demo run (${detail.results.length} records, audited).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load demo batch.';
      setBannerError(msg);
      if (msg.includes('Unable to reach')) {
        setHealthStatus('offline');
      }
    } finally {
      setIsLoadingDemo(false);
    }
  }, [applyRunDetail]);

  const handleSelectRun = useCallback(
    async (runId: string) => {
      if (!runId) return;
      setIsLoadingDemo(true);
      setBannerError(null);
      try {
        const detail = await getRunV2(runId);
        await applyRunDetail(detail);
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to load run.');
      } finally {
        setIsLoadingDemo(false);
      }
    },
    [applyRunDetail]
  );

  const handleUploadSubmit = useCallback(
    async (invoicesFile: File, bankFile: File) => {
      setIsUploading(true);
      setUploadError(null);
      setBannerError(null);
      try {
        const detail = await createUploadRunV2(invoicesFile, bankFile);
        await applyRunDetail(
          detail,
          `${detail.run.label}: reconciled ${detail.results.length} records.`
        );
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
    [applyRunDetail]
  );

  const handleReviewUpdated = useCallback(
    (updated: ReconciliationResultV2) => {
      setResults((prev) =>
        prev.map((row) =>
          'db_id' in row && row.db_id === updated.db_id ? updated : row
        )
      );
      setSelectedRecord(updated);
      if (activeRunId) {
        void refreshAudit(activeRunId);
      }
      showSuccess(`Review saved as ${updated.review_state.replace(/_/g, ' ')}.`);
    },
    [activeRunId, refreshAudit, showSuccess]
  );

  const msmeCount = useMemo(
    () => results.filter((row) => isMsmeOverdue(row.days_overdue)).length,
    [results]
  );

  const amountByStatus = useMemo(() => {
    const totals: Record<string, number> = {};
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
        'review_state' in row ? row.review_state : '',
        'solver_used' in row ? row.solver_used : '',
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

  const handleExportCsv = () => {
    if (activeRunId && !hasActiveFilters) {
      window.open(getRunExportCsvUrl(activeRunId), '_blank', 'noopener,noreferrer');
      window.setTimeout(() => void refreshAudit(activeRunId), 800);
      return;
    }
    downloadCsv(filteredRows);
  };

  const hasData = summary !== null;

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900">
      <Header
        healthStatus={healthStatus}
        onRefreshHealth={() => void refreshHealth()}
        onLoadDemo={() => void handleLoadDemo()}
        onOpenUpload={() => {
          setUploadError(null);
          setIsUploadModalOpen(true);
        }}
        isLoadingDemo={isLoadingDemo}
        hasData={hasData}
        apiBaseUrl={API_BASE_URL}
      />

      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        {bannerError ? (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              aria-label="Dismiss error"
              className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {bannerSuccess ? (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{bannerSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerSuccess(null)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-emerald-600 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {hasData && batchLabel ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900">
                Reconciliation Overview
              </h1>
              <p className="text-xs text-slate-500">
                Active run: <span className="font-medium text-slate-700">{batchLabel}</span> ·
                Click any row for math proof, human review &amp; follow-up draft
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {runs.length > 0 ? (
                <select
                  value={activeRunId ?? ''}
                  onChange={(e) => void handleSelectRun(e.target.value)}
                  aria-label="Switch reconciliation run"
                  className="h-9 max-w-[260px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-2xs focus:border-slate-400 focus:outline-none"
                >
                  {runs.map((r) => (
                    <option key={r.run_id} value={r.run_id}>
                      {r.label} ({r.run_id.slice(0, 6)})
                    </option>
                  ))}
                </select>
              ) : null}

              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('ledger')}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    activeTab === 'ledger'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" />
                  Ledger
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('audit');
                    if (activeRunId) void refreshAudit(activeRunId);
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    activeTab === 'audit'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  Audit &amp; Docs ({auditEvents.length})
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {!hasData && isLoadingDemo ? (
          <LoadingSkeleton />
        ) : !hasData ? (
          <EmptyState
            healthStatus={healthStatus}
            onLoadDemo={() => void handleLoadDemo()}
            onOpenUpload={() => {
              setUploadError(null);
              setIsUploadModalOpen(true);
            }}
            onRefreshHealth={() => void refreshHealth()}
            isLoadingDemo={isLoadingDemo}
            apiBaseUrl={API_BASE_URL}
          />
        ) : (
          <>
            <KpiCards
              summary={summary}
              totalRows={results.length}
              msmeAlertCount={msmeCount}
            />

            {activeTab === 'audit' ? (
              <AuditPanel documents={documents} events={auditEvents} />
            ) : (
              <>
                <BreakdownChart
                  breakdown={summary.status_breakdown}
                  amountByStatus={amountByStatus}
                  selectedStatus={selectedStatus}
                  onSelectStatus={setSelectedStatus}
                  totalInvoiced={summary.total_invoiced}
                  totalReceived={summary.total_received}
                />

                <FilterToolbar
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  selectedStatus={selectedStatus}
                  onSelectStatus={setSelectedStatus}
                  breakdown={summary.status_breakdown}
                  totalCount={results.length}
                  filteredCount={filteredRows.length}
                  onExportCsv={handleExportCsv}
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
              </>
            )}
          </>
        )}
      </main>

      <ProofDrawer
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
        onReviewUpdated={handleReviewUpdated}
        onDraftSaved={() => {
          if (activeRunId) void refreshAudit(activeRunId);
        }}
      />

      <UploadModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onSubmit={handleUploadSubmit}
        isSubmitting={isUploading}
        error={uploadError}
      />
    </div>
  );
}
