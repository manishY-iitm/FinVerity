import { describe, expect, it } from 'vitest';
import { combineInvoiceFiles } from './invoiceFiles';

describe('invoice upload preparation', () => {
  it('combines multiple JSON invoice registers into a supported single upload', async () => {
    const combined = await combineInvoiceFiles([
      new File(['[{"invoice_id":"A"}]'], 'a.json'),
      new File(['[{"invoice_id":"B"}]'], 'b.json'),
    ]);
    expect(combined.name).toBe('combined-invoice-register.json');
    expect(JSON.parse(await combined.text())).toEqual([{ invoice_id: 'A' }, { invoice_id: 'B' }]);
  });

  it('rejects mixed formats and non-record JSON', async () => {
    await expect(combineInvoiceFiles([new File(['[]'], 'a.json'), new File(['id'], 'b.csv')])).rejects.toThrow('every file is JSON');
    await expect(combineInvoiceFiles([new File(['[3]'], 'a.json'), new File(['[]'], 'b.json')])).rejects.toThrow('invoice objects');
  });
});
