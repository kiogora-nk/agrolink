import { Link } from 'react-router';
import { useSeo } from '../hooks/useSeo';

export default function NotFound() {
  useSeo('Page Not Found', { noindex: true });
  return (
    <div className="mx-auto max-w-lg rounded bg-white p-10 text-center shadow-sm">
      <h1 className="text-6xl font-extrabold text-amber-600">404</h1>
      <p className="mt-4 text-slate-600">Oops! The page you're looking for doesn't exist.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link to="/" className="btn-primary">Back to Home</Link>
        <Link to="/products" className="btn-outline">Browse Products</Link>
      </div>
    </div>
  );
}
