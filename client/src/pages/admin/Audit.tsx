import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { AdminNav } from '../../components/AdminNav';
import { Empty, ErrorState, PageHeader, Pagination, Spinner } from '../../components/ui';
import { useSeo } from '../../hooks/useSeo';
import { api } from '../../services/api';
import { AuditRow, type AuditEntry } from './UserDetail';

type Data = { entries: AuditEntry[]; page: number; pages: number; total: number; failures24h: number };
const CATEGORIES = [['all', 'Everything'], ['admin', 'Admin actions'], ['security', 'Security events'], ['auth', 'Sign-ins']] as const;

export default function Audit() {
  useSeo('Audit log', { noindex: true });
  const [f, setF] = useState({ category: 'all', status: 'all', q: '', page: 1 });
  const [term, setTerm] = useState('');
  const q = useQuery({
    queryKey: ['admin', 'audit', f],
    queryFn: () => api<Data>(`/api/admin/audit?${new URLSearchParams({ ...f, page: String(f.page) })}`),
    placeholderData: keepPreviousData,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setF({ ...f, q: term.trim(), page: 1 });
  };
  return (
    <div>
      <AdminNav />
      <PageHeader title="Audit log" subtitle="Who did what, when and from where. Entries cannot be edited or deleted." />
      {q.data && q.data.failures24h > 0 && (
        <button type="button" onClick={() => setF({ ...f, status: 'failure', page: 1 })} className="mb-3 block w-full rounded border border-red-200 bg-red-50 p-3 text-left text-sm text-red-800">
          <strong>{q.data.failures24h}</strong> failed or refused action{q.data.failures24h === 1 ? '' : 's'} in the last 24 hours (wrong passwords, access denied). Show them
        </button>
      )}
      <div className="-mx-4 mb-3 overflow-x-auto px-4">
        <div className="flex w-max gap-2">
          {CATEGORIES.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setF({ ...f, category: k, page: 1 })} className={`rounded-full px-4 py-2 text-sm font-semibold ${f.category === k ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 shadow-sm'}`}>{l}</button>
          ))}
        </div>
      </div>
      <form onSubmit={submit} className="mb-3 flex flex-wrap gap-2" role="search">
        <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Person, action, item or IP" aria-label="Search the log" className="input mt-0 min-w-0 flex-1" />
        <button type="submit" className="btn-dark">Search</button>
        <select aria-label="Result" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })} className="input mt-0 w-auto">
          <option value="all">Any result</option><option value="success">Succeeded</option><option value="failure">Failed / refused</option>
        </select>
      </form>
      {q.isPending ? <Spinner /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.entries.length ? (
        <div className="card">
          <p className="text-sm text-slate-600">{q.data.total} entr{q.data.total === 1 ? 'y' : 'ies'}</p>
          <ul className="divide-y">{q.data.entries.map((e) => <AuditRow key={e.id} e={e} />)}</ul>
          <Pagination page={q.data.page} pages={q.data.pages} onPage={(page) => setF({ ...f, page })} />
        </div>
      ) : <Empty>Nothing recorded for this filter.</Empty>}
    </div>
  );
}
