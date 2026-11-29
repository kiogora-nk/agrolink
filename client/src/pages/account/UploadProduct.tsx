import { useNavigate } from 'react-router';
import { ProductFields, type ProductFormValues } from '../../components/ProductFields';
import { useMe } from '../../hooks/data';
import { useAction } from '../../hooks/useAction';
import { useSeo } from '../../hooks/useSeo';
import { api, toForm } from '../../services/api';

export const CATEGORIES = ['fruits', 'seedlings', 'vegetables', 'grains', 'dairy', 'livestock'] as const;

export default function UploadProduct() {
  useSeo('Add Product', { noindex: true });
  const { user } = useMe();
  const navigate = useNavigate();
  const admin = Boolean(user?.can.admin);
  const submit = useAction((v: ProductFormValues) => api<{ message: string }>('/api/products', { form: toForm({ ...v }) }), {
    invalidate: [['products'], ['home'], ['admin']],
    onSuccess: () => navigate(admin ? '/admin/products' : '/dashboard'),
  });
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-bold">Add New Product</h1>
      <p className="mb-6 mt-1 text-slate-600">
        {admin ? 'Your product will be published immediately.' : 'Your product will be reviewed by an admin before it goes live.'}
      </p>
      <div className="card">
        <ProductFields categories={CATEGORIES} admin={admin} pending={submit.isPending} submitLabel={admin ? 'Publish Product' : 'Submit for Review'} onSubmit={(v) => submit.run(v)} />
      </div>
    </div>
  );
}
