import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { KpiCards } from './components/KpiCards';
import { BreakdownChart } from './components/BreakdownChart';
import { FilterToolbar } from './components/FilterToolbar';
import { ReconciliationTable } from './components/ReconciliationTable';
import { ProofDrawer } from './components/ProofDrawer';
import { UploadModal } from './components/UploadModal';
import { EmptyState } from './components/EmptyState';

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
        hasData={Boolean(data)}
        apiBaseUrl={API_BASE_URL}
      />

      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        {/* Global status banners */}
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

        {/* Active batch heading */}
        {data && batchLabel ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900">
                Reconciliation Overview
              </h1>
              <p className="text-xs text-slate-500">
                Active batch: <span className="font-medium text-slate-700">{batchLabel}</span> ·
                Click any row for math proof &amp; follow-up draft
              </p>
            </div>
          </div>
        ) : null}

        {!data && isLoadingDemo ? (
          <LoadingSkeleton />
        ) : !data ? (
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
              summary={data.summary}
              totalRows={results.length}
              msmeAlertCount={msmeCount}
            />

            <BreakdownChart
              breakdown={data.summary.status_breakdown}
              amountByStatus={amountByStatus}
              selectedStatus={selectedStatus}
              onSelectStatus={setSelectedStatus}
              totalInvoiced={data.summary.total_invoiced}
              totalReceived={data.summary.total_received}
            />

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
          </>
        )}
      </main>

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
    </div>
  );
}
