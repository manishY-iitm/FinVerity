import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';

export interface SearchResult { title: string; detail: string; href: string }

export function WorkspaceSearch({ results, onClose }: { results: SearchResult[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const matching = (needle ? results.filter((result) => `${result.title} ${result.detail}`.toLowerCase().includes(needle)) : results.filter(({ detail }) => detail === 'Workspace')).slice(0, 12);
  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    return () => current?.close();
  }, []);

  return (
    <dialog className="workspace-search-dialog dashboard-panel" ref={dialog} aria-labelledby="workspace-search-heading" onCancel={onClose} data-lenis-prevent>
      <div className="panel-heading">
        <div><h2 id="workspace-search-heading">Search workspace</h2><p>Find a page, invoice, transaction or buyer in the active run.</p></div>
        <button type="button" className="icon-button" aria-label="Close workspace search" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="search-dialog-content">
        <label className="workspace-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search workspace records</span>
          <input autoFocus type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Invoice ID, buyer or UTR" />
        </label>
        {matching.length ? <ul>{matching.map((result) => (
          <li key={result.href}><a href={result.href} onClick={onClose}><span><strong>{result.title}</strong><small>{result.detail}</small></span><ArrowUpRight size={16} /></a></li>
        ))}</ul> : <p role="status" className="table-note">No matching records.</p>}
      </div>
    </dialog>
  );
}
