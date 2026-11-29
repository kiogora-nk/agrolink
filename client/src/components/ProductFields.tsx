import { useState, type FormEvent } from 'react';
import type { Product } from '../types';
import { FieldError, Picture } from './ui';

export type ProductFormValues = {
  name: string;
  description: string;
  price: string;
  stock: string;
  category: string;
  subCategory: string;
  organic: boolean;
  featured: boolean;
  status: string;
  imageUrl: string;
  image: File | null;
};

/** Shared product form for farmers (Add Product) and admins (New/Edit). */
export function ProductFields({
  initial,
  categories,
  admin,
  pending,
  submitLabel,
  onSubmit,
}: {
  initial?: Product | null;
  categories: readonly string[];
  admin: boolean;
  pending: boolean;
  submitLabel: string;
  onSubmit: (v: ProductFormValues) => void;
}) {
  const [v, setV] = useState<ProductFormValues>({
    name: initial?.name ?? '',
    description: initial?.description ?? '',
    price: initial ? String(initial.price) : '',
    stock: initial ? String(initial.stock) : '0',
    category: initial?.category || categories[0] || 'fruits',
    subCategory: initial?.subCategory ?? '',
    organic: initial?.organic ?? false,
    featured: initial?.featured ?? false,
    status: initial?.status ?? 'approved',
    imageUrl: initial?.image?.startsWith('http') && !initial.image.includes('res.cloudinary.com') ? initial.image : '',
    image: null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof ProductFormValues>(k: K, val: ProductFormValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!v.name.trim()) errs.name = 'Product name is required.';
    const price = Number(v.price);
    if (v.price === '' || !Number.isFinite(price) || price < 0) errs.price = 'Please enter a valid price.';
    setErrors(errs);
    if (!Object.keys(errs).length) onSubmit(v);
  };
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="pf-name" className="label">Product Name</label>
        <input id="pf-name" value={v.name} onChange={(e) => set('name', e.target.value)} className="input" />
        <FieldError message={errors.name} />
      </div>
      <div>
        <label htmlFor="pf-desc" className="label">Description</label>
        <textarea id="pf-desc" rows={3} value={v.description} onChange={(e) => set('description', e.target.value)} className="input" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="pf-price" className="label">Price (KES)</label>
          <input id="pf-price" type="number" step="0.01" min="0" inputMode="decimal" value={v.price} onChange={(e) => set('price', e.target.value)} className="input" />
          <FieldError message={errors.price} />
        </div>
        <div>
          <label htmlFor="pf-stock" className="label">Stock</label>
          <input id="pf-stock" type="number" min="0" inputMode="numeric" value={v.stock} onChange={(e) => set('stock', e.target.value)} className="input" />
        </div>
        <div>
          <label htmlFor="pf-cat" className="label">Category</label>
          <select id="pf-cat" value={v.category} onChange={(e) => set('category', e.target.value)} className="input">
            {categories.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
          </select>
        </div>
      </div>
      {admin && (
        <div>
          <label htmlFor="pf-sub" className="label">Sub-category (optional)</label>
          <input id="pf-sub" value={v.subCategory} onChange={(e) => set('subCategory', e.target.value)} className="input" placeholder="e.g. Dragon Fruit, Avocado" />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <div>
          <label htmlFor="pf-img" className="label">Image upload</label>
          <input id="pf-img" type="file" accept="image/*" onChange={(e) => set('image', e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded file:border-0 file:bg-amber-50 file:px-3 file:py-2 file:font-semibold file:text-amber-800" />
          <label htmlFor="pf-url" className="label mt-3">or Image URL</label>
          <input id="pf-url" value={v.imageUrl} onChange={(e) => set('imageUrl', e.target.value)} className="input" placeholder="https://..." />
        </div>
        {initial?.image && (
          <div className="w-32">
            <p className="label">Current</p>
            <div className="mt-1 aspect-square overflow-hidden rounded bg-slate-100"><Picture value={initial.image} alt="Current product image" /></div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.organic} onChange={(e) => set('organic', e.target.checked)} className="h-5 w-5" /> Organic</label>
        {admin && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.featured} onChange={(e) => set('featured', e.target.checked)} className="h-5 w-5" /> Featured on homepage</label>}
      </div>
      {admin && (
        <div>
          <label htmlFor="pf-status" className="label">Status</label>
          <select id="pf-status" value={v.status} onChange={(e) => set('status', e.target.value)} className="input sm:w-56">
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full py-3 sm:w-auto">{pending ? 'Saving…' : submitLabel}</button>
    </form>
  );
}
