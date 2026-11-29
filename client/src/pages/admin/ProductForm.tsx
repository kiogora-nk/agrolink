import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { AdminNav } from '../../components/AdminNav';
import { ProductFields, type ProductFormValues } from '../../components/ProductFields';
import { ErrorState, Spinner } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api, toForm } from '../../services/api';
import type { Product } from '../../types';
import { CATEGORIES } from '../account/UploadProduct';

export default function AdminProductForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  useSeo(editing ? 'Edit Product' : 'New Product', { noindex: true });
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['admin', 'product', id], queryFn: () => api<{ product: Product }>(`/api/admin/products/${id}`), enabled: editing });
  const save = useAction(
    (v: ProductFormValues) =>
      api<{ message: string }>(editing ? `/api/admin/products/${id}` : '/api/admin/products', { method: editing ? 'PUT' : 'POST', form: toForm({ ...v }) }),
    { invalidate: [['admin'], ['products'], ['home'], ['product']], onSuccess: () => navigate('/admin/products') },
  );
  if (editing && q.isPending) return <Spinner />;
  if (editing && q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="mx-auto max-w-3xl">
      <AdminNav />
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">{editing ? 'Edit Product' : 'New Product'}</h1>
        <Link to="/admin/products" className="text-sm font-semibold text-amber-700">Back to Products</Link>
      </div>
      <div className="card">
        <ProductFields
          key={q.data?.product.id ?? 'new'}
          initial={q.data?.product}
          categories={CATEGORIES}
          admin
          pending={save.isPending}
          submitLabel={editing ? 'Save Changes' : 'Create Product'}
          onSubmit={(v) => save.run(v)}
        />
      </div>
    </div>
  );
}
