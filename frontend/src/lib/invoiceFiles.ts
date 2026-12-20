export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export async function combineInvoiceFiles(files: File[]): Promise<File> {
  if (!files.length) throw new Error('Choose an invoice register.');
  if (files.length === 1) return files[0];
  if (!files.every(({ name }) => name.toLowerCase().endsWith('.json'))) {
    throw new Error('Multiple registers can be combined when every file is JSON.');
  }
  const rows: unknown[] = [];
  for (const file of files) {
    let parsed: unknown;
    try { parsed = JSON.parse(await file.text()); }
    catch { throw new Error(`Could not read ${file.name} as JSON.`); }
    if (!Array.isArray(parsed) || !parsed.every((item) => item !== null && typeof item === 'object' && !Array.isArray(item))) {
      throw new Error(`${file.name} must contain a JSON array of invoice objects.`);
    }
    if (rows.length + parsed.length > 250) throw new Error('Combined registers must contain 250 invoices or fewer.');
    rows.push(...parsed);
  }
  const combined = new File([JSON.stringify(rows)], 'combined-invoice-register.json', {type:'application/json'});
  if (combined.size > MAX_DOCUMENT_BYTES) throw new Error('The combined invoice register exceeds 5 MiB.');
  return combined;
}
