import { afterEach, expect, it, vi } from 'vitest';
import { createUploadRunV2 } from './api';

afterEach(() => { vi.unstubAllGlobals(); });

it('sends PDF credentials and statement dates in the multipart body', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const fetchRun = vi.fn().mockResolvedValue(new Response('{}', {
    status: 200, headers: { 'Content-Type': 'application/json' },
  }));
  vi.stubGlobal('fetch', fetchRun);
  const invoice = new File(['invoice fixture'], 'invoice.pdf');
  const bank = new File(['bank fixture'], 'bank.pdf');

  await createUploadRunV2(invoice, bank, 'Synthetic QA', {
    invoicePdfPassword: 'synthetic-invoice-password',
    bankPdfPassword: 'synthetic-bank-password',
    statementFrom: '2026-12-01',
    statementTo: '2026-12-31',
  });

  const [url, request] = fetchRun.mock.calls[0] as [string, RequestInit];
  expect(url).toMatch(/\/api\/v2\/runs$/);
  expect(url).not.toContain('password');
  expect(request.method).toBe('POST');
  const form = request.body as FormData;
  expect((form.get('invoices_file') as File).name).toBe('invoice.pdf');
  expect((form.get('bank_file') as File).name).toBe('bank.pdf');
  expect(form.get('invoice_pdf_password')).toBe('synthetic-invoice-password');
  expect(form.get('bank_pdf_password')).toBe('synthetic-bank-password');
  expect(form.get('statement_from')).toBe('2026-12-01');
  expect(form.get('statement_to')).toBe('2026-12-31');
});
