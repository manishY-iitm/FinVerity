import type { PdfUploadOptions } from './api';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkHealth, createDemoRunV2, createUploadRunV2, getRunAuditV2, getRunV2,
  listRunsV2, reconcileDemo, reconcileFiles,
} from './api';
import { endpointUnavailable, fromRun } from './workspace';
import type { Batch } from './workspace';
import type { AuditEvent, ReconciliationResultV2, RunSummary } from '../types/contract';

type Operation = 'demo' | 'upload' | 'open';
type ApiMode = 'checking' | 'v1' | 'v2';
type Health = 'checking' | 'live' | 'offline';

export function messageFor(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function useWorkspace(enabled = true) {
  const [health, setHealth] = useState<Health>('checking');
  const [mode, setMode] = useState<ApiMode>('checking');
  const [batch, setBatch] = useState<Batch | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [audit, setAudit] = useState<{ runId: string; events: AuditEvent[]; error: string | null } | null>(null);
  const [auditRevision, setAuditRevision] = useState(0);
  const operationLock = useRef(false);
  const historyRequest = useRef(0);
  const activeRunId = batch?.run?.run_id;

  const loadHistory = useCallback(async () => {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await listRunsV2();
      if (request !== historyRequest.current) return;
      setRuns(list);
      setMode('v2');
    } catch (failure) {
      if (request !== historyRequest.current) return;
      if (endpointUnavailable(failure)) {
        setMode('v1');
        setRuns([]);
      } else {
        setHistoryError(messageFor(failure, 'Could not load saved runs.'));
      }
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    setHealth('checking');
    const ok = await checkHealth();
    setHealth(ok ? 'live' : 'offline');
    if (ok) {
      void loadHistory();
    } else {
      setHistoryLoading(false);
      setHistoryError('Connect to the reconciliation API to load saved runs.');
    }
  }, [loadHistory]);

  useEffect(() => {
    if (!enabled) return;
    void refreshHealth();
    const timer = window.setInterval(async () => {
      setHealth(await checkHealth() ? 'live' : 'offline');
    }, 30_000);
    return () => {
      window.clearInterval(timer);
      historyRequest.current += 1;
    };
  }, [enabled, refreshHealth]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!enabled || !activeRunId) return;
    let current = true;
    setAudit((previous) => previous?.runId === activeRunId ? { ...previous, error: null } : null);
    void getRunAuditV2(activeRunId).then(
      (events) => { if (current) setAudit({ runId: activeRunId, events, error: null }); },
      (failure) => {
        if (current) {
          setAudit((previous) => ({
            runId: activeRunId,
            events: previous?.runId === activeRunId ? previous.events : [],
            error: messageFor(failure, 'Could not load the audit trail.'),
          }));
        }
      },
    );
    return () => { current = false; };
  }, [activeRunId, auditRevision, enabled]);

  const refreshAudit = useCallback(() => setAuditRevision((version) => version + 1), []);

  async function runOperation(kind: Operation, request: () => Promise<Batch>) {
    if (operationLock.current) return false;
    operationLock.current = true;
    setOperation(kind);
    setError(null);
    setUploadError(null);
    try {
      const next = await request();
      setBatch(next);
      setHealth('live');
      if (kind !== 'open') {
        const count = next.results.length;
        setNotice(`${count} ${count === 1 ? 'record' : 'records'} reconciled.`);
        if (next.run) void loadHistory();
      }
      return true;
    } catch (failure) {
      const message = messageFor(failure, 'Unable to complete the reconciliation request.');
      if (kind === 'upload') setUploadError(message);
      else setError(message);
      return false;
    } finally {
      operationLock.current = false;
      setOperation(null);
    }
  }

  async function loadDemo() {
    return runOperation('demo', async () => {
      if (mode !== 'v1') {
        try {
          return fromRun(await createDemoRunV2());
        } catch (failure) {
          if (!endpointUnavailable(failure)) throw failure;
          setMode('v1');
        }
      }
      return { ...await reconcileDemo(), run: null, label: 'Synthetic MSME Demo Batch', source: 'demo', documents: [] };
    });
  }

  async function upload(invoices: File, bank: File, label: string, options?: PdfUploadOptions) {
    return runOperation('upload', async () => {
      if (mode !== 'v1') {
        try {
          return fromRun(await createUploadRunV2(invoices, bank, label, options));
        } catch (failure) {
          if (!endpointUnavailable(failure)) throw failure;
          setMode('v1');
        }
      }
      if (options && Object.values(options).some(Boolean)) {
        throw new Error('PDF passwords and statement date ranges require the current backend. Restart it and try again.');
      }
      return {
        ...await reconcileFiles(invoices, bank),
        run: null,
        label: label.trim() || `${invoices.name} + ${bank.name}`,
        source: 'upload',
        documents: [],
      };
    });
  }

  function selectRun(runId: string) {
    return runOperation('open', async () => fromRun(await getRunV2(runId)));
  }

  function applyReview(updated: ReconciliationResultV2) {
    setBatch((current) => {
      if (!current?.results.some((row) => 'db_id' in row && row.db_id === updated.db_id)) return current;
      return {
        ...current,
        results: current.results.map((row) => 'db_id' in row && row.db_id === updated.db_id ? updated : row),
      };
    });
    setNotice(`Review saved as ${updated.review_state.toLowerCase().replace(/_/g, ' ')}.`);
    refreshAudit();
  }

  return {
    health, mode, batch, runs, historyLoading, historyError, operation, error, uploadError, notice,
    audit: audit?.runId === activeRunId ? audit : null,
    refreshHealth, loadHistory, refreshAudit, loadDemo, upload, selectRun, applyReview, setNotice, setError,
    clearUploadError: () => setUploadError(null),
  };
}
