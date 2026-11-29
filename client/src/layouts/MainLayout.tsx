import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import { IconBell, IconClose, IconMail, IconMenu, IconPhone, IconSearch, IconWhatsapp } from '../components/Icons';
import { SocialRow } from '../components/SocialRow';
import { Picture, Spinner } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { useConfig, useMe, useSetMe } from '../hooks/data';
import { api, onSlowRequests } from '../services/api';
import type { Notification } from '../types';
import { date, telLink, waLink } from '../utils/format';

function SearchBox({ onDone, compact = false }: { onDone?: () => void; compact?: boolean }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(q.trim() ? `/products?search=${encodeURIComponent(q.trim())}` : '/products');
    setQ('');
    onDone?.();
  };
  return (
    <form onSubmit={submit} role="search" className={compact ? 'relative ml-1' : 'relative py-2'}>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search products..."
        aria-label="Search products"
        className={`rounded-full border border-amber-400/60 bg-white/10 px-4 py-1.5 pr-9 text-sm text-white placeholder-amber-200/80 transition-all focus:bg-white/20 focus:outline-none focus:ring-2 focus:ring-amber-400 ${
          compact ? 'w-44 focus:w-56' : 'w-full py-2'
        }`}
      />
      <button type="submit" aria-label="Search" className="absolute right-3 top-1/2 -translate-y-1/2 text-amber-300 hover:text-white">
        <IconSearch />
      </button>
    </form>
  );
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const { data } = useQuery({
    queryKey: ['notifications', 'summary'],
    queryFn: () => api<{ unread: number; recent: Notification[] }>('/api/notifications/summary'),
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('click', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const unread = data?.unread ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-full p-2 text-amber-300 hover:bg-slate-800 hover:text-white"
        aria-label={`Notifications (${unread} unread)`}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <IconBell />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {unread < 10 ? unread : '9+'}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-gray-200 bg-white text-slate-900 shadow-xl">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="font-bold">Notifications</span>
            {unread > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{unread} new</span>}
          </div>
          <div className="max-h-72 overflow-y-auto">
            {data?.recent.length ? (
              data.recent.map((n) => (
                <div key={n.id} className={`border-b px-4 py-3 text-sm ${n.read ? '' : 'bg-amber-50'}`}>
                  {n.title && <p className="font-semibold">{n.title}</p>}
                  <p className="text-slate-600">{n.message}</p>
                  <small className="text-gray-400">{date(n.createdAt)}</small>
                </div>
              ))
            ) : (
              <div className="px-4 py-6 text-center text-sm text-gray-500">No notifications yet.</div>
            )}
          </div>
          <Link to="/notifications" className="block bg-slate-50 py-2.5 text-center text-sm font-semibold text-amber-700 hover:bg-slate-100">
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );
}

function SlowServerBanner() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const off = onSlowRequests(setSlow);
    return () => {
      off();
    };
  }, []);
  if (!slow) return null;
  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-[60] bg-amber-100 px-4 py-2 text-center text-sm font-semibold text-amber-900 shadow" role="status">
      Waking up the server, this can take up to a minute after a quiet period…
    </div>
  );
}

const linkCls = ({ isActive }: { isActive: boolean }) => (isActive ? 'text-amber-300' : 'hover:text-amber-300');

export function MainLayout() {
  const cfg = useConfig();
  const { user } = useMe();
  const setMe = useSetMe();
  const qc = useQueryClient();
  const { notify } = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);

  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* the cookie is cleared server-side; sign out locally regardless */
    }
    setMe(null);
    qc.clear();
    notify('You have been logged out.', 'info');
    navigate('/');
  };

  const c = cfg.company;
  const roleLinks = user ? (
    <>
      {user.can.manageProducts && <NavLink to="/upload-product" className={linkCls}>Add Product</NavLink>}
      {user.can.chief ? (
        <NavLink to="/chief-admin" className={linkCls}>Chief Admin</NavLink>
      ) : user.can.admin ? (
        <NavLink to="/admin" className={linkCls}>Admin</NavLink>
      ) : null}
      {user.can.pos && <NavLink to="/pos" className={linkCls}>POS</NavLink>}
      <NavLink to="/dashboard" className={linkCls}>Dashboard</NavLink>
    </>
  ) : null;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[80] focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="no-print bg-slate-900 text-white shadow-lg">
        <div className="container mx-auto px-4">
          <div className="flex items-center justify-between py-3">
            <Link to="/" className="flex min-w-0 items-center gap-2 text-lg font-bold sm:text-xl">
              <img src="/logo.jpg" alt={`${c.name} logo`} className="h-9 w-auto shrink-0 sm:h-10" width="53" height="40" />
              <span className="truncate">{c.name}</span>
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="rounded p-2 hover:bg-slate-800 md:hidden"
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
            >
              {menuOpen ? <IconClose /> : <IconMenu />}
            </button>
            <nav className="hidden flex-wrap items-center gap-x-5 gap-y-2 md:flex" aria-label="Main">
              <NavLink to="/products" className={linkCls}>Products</NavLink>
              <NavLink to="/training" className={linkCls}>Training</NavLink>
              <NavLink to="/disease-detection" className={linkCls}>Crop AI</NavLink>
              <NavLink to="/blog" className={linkCls}>Blog</NavLink>
              <NavLink to="/contact" className={linkCls}>Contact</NavLink>
              <SearchBox compact />
              {user ? (
                <>
                  {roleLinks}
                  <NotificationBell />
                  <Link to="/profile" className="flex items-center hover:opacity-80" title="My profile" aria-label="My profile">
                    {user.avatar ? (
                      <Picture value={user.avatar} alt={user.username} className="h-9 w-9 rounded-full border-2 border-amber-400 object-cover" width={36} height={36} />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-amber-400 bg-slate-800 text-sm font-bold text-amber-300">
                        {user.username[0]?.toUpperCase()}
                      </span>
                    )}
                  </Link>
                  <button type="button" onClick={logout} className="hover:text-amber-300">Logout</button>
                </>
              ) : (
                <>
                  <NavLink to="/login" className={linkCls}>Login</NavLink>
                  <Link to="/register" className="rounded bg-amber-400 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-300">Register</Link>
                </>
              )}
            </nav>
          </div>
          {menuOpen && (
            <nav id="mobile-menu" className="flex max-h-[calc(100vh-4rem)] flex-col gap-1 overflow-y-auto pb-3 md:hidden" aria-label="Main">
              <SearchBox onDone={() => setMenuOpen(false)} />
              {[
                ['/products', 'Products'],
                ['/training', 'Training'],
                ['/disease-detection', 'Crop AI'],
                ['/climate', 'Climate'],
                ['/blog', 'Blog'],
                ['/contact', 'Contact'],
              ].map(([to, label]) => (
                <NavLink key={to} to={to} className="block py-2.5 text-base hover:text-amber-300">{label}</NavLink>
              ))}
              {user ? (
                <>
                  {user.can.manageProducts && <NavLink to="/upload-product" className="block py-2.5 hover:text-amber-300">Add Product</NavLink>}
                  {user.can.chief ? (
                    <NavLink to="/chief-admin" className="block py-2.5 hover:text-amber-300">Chief Admin</NavLink>
                  ) : user.can.admin ? (
                    <NavLink to="/admin" className="block py-2.5 hover:text-amber-300">Admin</NavLink>
                  ) : null}
                  {user.can.pos && <NavLink to="/pos" className="block py-2.5 hover:text-amber-300">Point of Sale</NavLink>}
                  <NavLink to="/dashboard" className="block py-2.5 hover:text-amber-300">Dashboard</NavLink>
                  <NavLink to="/notifications" className="block py-2.5 hover:text-amber-300">Notifications</NavLink>
                  <NavLink to="/profile" className="block py-2.5 hover:text-amber-300">My Profile</NavLink>
                  <button type="button" onClick={logout} className="block py-2.5 text-left hover:text-amber-300">Logout</button>
                </>
              ) : (
                <>
                  <NavLink to="/login" className="block py-2.5 hover:text-amber-300">Login</NavLink>
                  <Link to="/register" className="mt-1 block rounded bg-amber-400 px-4 py-2.5 text-center font-semibold text-slate-950 hover:bg-amber-300">Register</Link>
                </>
              )}
            </nav>
          )}
        </div>
      </header>

      <main id="main" className="container mx-auto min-h-[100svh] w-full flex-1 px-4 py-6 md:py-8">
        <Suspense fallback={<Spinner />}>
          <Outlet />
        </Suspense>
      </main>

      <footer className="no-print mt-12 bg-gray-800 py-8 text-white">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
            <div>
              <h2 className="mb-3 text-lg font-bold">{c.name}</h2>
              <p className="text-sm">Quality dragon fruits, avocado seedlings, and farming training.</p>
            </div>
            <div>
              <h2 className="mb-3 text-lg font-bold">Quick Links</h2>
              <ul className="space-y-2 text-sm">
                {[['/products', 'Products'], ['/training', 'Training'], ['/climate', 'Climate'], ['/disease-detection', 'Crop AI'], ['/blog', 'Blog'], ['/contact', 'Contact']].map(([to, label]) => (
                  <li key={to}><Link to={to} className="hover:text-amber-300">{label}</Link></li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="mb-3 text-lg font-bold">Contact</h2>
              <ul className="space-y-2 text-sm">
                <li className="flex items-center gap-2"><span className="text-amber-300"><IconPhone className="h-4 w-4" /></span><a href={telLink(c.phone)} className="hover:text-amber-300">Call: {c.phone}</a></li>
                <li className="flex items-center gap-2"><span className="text-amber-300"><IconPhone className="h-4 w-4" /></span><a href={telLink(c.phoneAlt)} className="hover:text-amber-300">Call: {c.phoneAlt}</a></li>
                <li className="flex items-center gap-2"><span className="text-green-400"><IconWhatsapp className="h-4 w-4" /></span><a href={waLink(c.whatsapp)} target="_blank" rel="noopener" className="hover:text-amber-300">WhatsApp: {c.whatsapp}</a></li>
                <li className="flex items-center gap-2"><span className="text-green-400"><IconWhatsapp className="h-4 w-4" /></span><a href={waLink(c.whatsappAlt)} target="_blank" rel="noopener" className="hover:text-amber-300">WhatsApp: {c.whatsappAlt}</a></li>
                <li className="flex items-center gap-2"><span className="text-amber-300"><IconMail className="h-4 w-4" /></span><a href={`mailto:${c.email}`} className="break-all hover:text-amber-300">{c.email}</a></li>
              </ul>
            </div>
            <div>
              <h2 className="mb-3 text-lg font-bold">Follow Us</h2>
              <SocialRow />
            </div>
          </div>
          <div className="mt-8 border-t border-gray-700 pt-4 text-center text-sm">
            &copy; {new Date().getFullYear()} {c.name}. All rights reserved.
          </div>
        </div>
      </footer>

      {cfg.social.whatsapp && !pathname.startsWith('/pos') && (
        <a href={cfg.social.whatsapp} target="_blank" rel="noopener" aria-label="Chat on WhatsApp"
          className="no-print fixed bottom-5 right-5 z-50 rounded-full bg-green-600 p-4 text-white shadow-lg hover:bg-green-500">
          <IconWhatsapp className="h-6 w-6" />
        </a>
      )}
      <SlowServerBanner />
      <ScrollRestoration />
    </div>
  );
}
