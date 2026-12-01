/* Shapes for API responses, built from lean documents (fast, no hydration). */
import type { Types } from 'mongoose';

type Lean = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const oid = (v: unknown) => (v ? String((v as { _id?: Types.ObjectId })._id ?? v) : null);

export function userRef(u: Lean | null | undefined) {
  if (!u || typeof u !== 'object' || !('username' in u)) return null;
  return {
    id: String(u._id),
    username: u.username,
    verified: Boolean(u.verified),
    avatar: u.avatar || '',
    role: u.role,
    batchNumber: u.batchNumber || '',
    location: u.location || '',
  };
}

export function productCard(p: Lean) {
  return {
    id: p.num,
    name: p.name,
    description: p.description || '',
    price: p.price ?? 0,
    category: p.category || '',
    subCategory: p.subCategory || '',
    image: p.image || '',
    stock: p.stock ?? 0,
    organic: Boolean(p.organic),
    featured: Boolean(p.featured),
    status: p.status,
    views: p.views ?? 0,
    farmer: userRef(p.farmer),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function reviewOut(r: Lean) {
  return {
    id: String(r._id),
    rating: r.rating,
    comment: r.comment || '',
    verifiedPurchase: Boolean(r.verifiedPurchase),
    starter: Boolean(r.starter),
    createdAt: r.createdAt,
    user: userRef(r.user),
    product: r.product && typeof r.product === 'object' && 'num' in r.product ? { id: r.product.num, name: r.product.name } : null,
  };
}

export function orderOut(o: Lean) {
  const user = o.user && typeof o.user === 'object' && 'username' in o.user ? o.user : null;
  return {
    id: o.num,
    orderNumber: o.orderNumber || '',
    receiptNumber: o.receiptNumber || '',
    productId: o.productNum ?? (o.product && typeof o.product === 'object' ? o.product.num : null),
    productName: o.productName || (o.product && typeof o.product === 'object' ? o.product.name : 'Product'),
    unitPrice: o.unitPrice ?? (o.quantity ? (o.totalPrice || 0) / o.quantity : 0),
    quantity: o.quantity ?? 1,
    totalPrice: o.totalPrice ?? 0,
    status: o.status,
    deliveryAddress: o.deliveryAddress || '',
    deliveryPhone: o.deliveryPhone || '',
    notes: o.notes || '',
    createdAt: o.createdAt,
    deliveredAt: o.deliveredAt || null,
    user: user
      ? {
          id: String(user._id),
          username: user.username,
          email: user.email || '',
          phone: user.phone || '',
          location: user.location || '',
        }
      : null,
  };
}

export function notificationOut(n: Lean) {
  return { id: String(n._id), title: n.title || '', message: n.message || '', type: n.type || '', read: Boolean(n.read), createdAt: n.createdAt };
}

export function blogCard(b: Lean, bodyChars = 200) {
  return {
    id: b.num,
    title: b.title,
    slug: b.slug,
    excerpt: (b.body || '').slice(0, bodyChars),
    image: b.image || '',
    published: Boolean(b.published),
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    author: userRef(b.author),
  };
}

export function saleOut(s: Lean) {
  const name = (u: unknown) => (u && typeof u === 'object' && 'username' in (u as Lean) ? (u as Lean).username : null);
  return {
    id: s.num,
    saleNumber: s.saleNumber || String(s.num),
    cashier: name(s.cashier),
    cashierId: oid(s.cashier),
    customerName: s.customerName || '',
    customerPhone: s.customerPhone || '',
    subtotal: s.subtotal ?? 0,
    total: s.total ?? 0,
    paymentMethod: s.paymentMethod,
    paymentStatus: s.paymentStatus,
    paymentReference: s.paymentReference || '',
    amountTendered: s.amountTendered ?? null,
    changeGiven: s.changeGiven ?? null,
    status: s.status,
    notes: s.notes || '',
    items: (s.items || []).map((i: Lean) => ({
      productId: i.productNum ?? null,
      productName: i.productName,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
    })),
    itemCount: (s.items || []).reduce((a: number, i: Lean) => a + (i.quantity || 0), 0),
    createdAt: s.createdAt,
    confirmedAt: s.confirmedAt || null,
    confirmedBy: name(s.confirmedBy),
    voidedAt: s.voidedAt || null,
    voidedBy: name(s.voidedBy),
    voidReason: s.voidReason || '',
  };
}
