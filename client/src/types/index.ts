export type Role = 'customer' | 'farmer' | 'cashier' | 'staff' | 'admin' | 'chief_admin';

export type SessionUser = {
  id: string;
  username: string;
  email: string;
  phone: string;
  role: Role;
  avatar: string;
  bio: string;
  location: string;
  verified: boolean;
  batchNumber: string;
  createdAt: string;
  /** Permissions from the server (it re-checks every action itself). */
  permissions: string[];
  can: { admin: boolean; chief: boolean; manageProducts: boolean; pos: boolean; managePos: boolean };
};

export type UserRef = { id: string; username: string; verified: boolean; avatar: string; role: Role; batchNumber: string; location: string };

export type Product = {
  id: number;
  name: string;
  description: string;
  price: number;
  category: string;
  subCategory: string;
  image: string;
  stock: number;
  organic: boolean;
  featured: boolean;
  status: 'pending' | 'approved' | 'rejected';
  views: number;
  farmer: UserRef | null;
  createdAt: string;
};

export type Review = {
  id: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  starter: boolean;
  createdAt: string;
  user: UserRef | null;
  product: { id: number; name: string } | null;
};

export type Order = {
  id: number;
  orderNumber: string;
  receiptNumber: string;
  productId: number | null;
  productName: string;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  status: 'pending' | 'confirmed' | 'delivered' | 'cancelled';
  deliveryAddress: string;
  deliveryPhone: string;
  notes: string;
  createdAt: string;
  deliveredAt: string | null;
  user: { id: string; username: string; email: string; phone: string; location: string } | null;
};

export type Notification = { id: string; title: string; message: string; type: string; read: boolean; createdAt: string };

export type BlogCard = {
  id: number;
  title: string;
  slug: string;
  excerpt: string;
  image: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
  author: UserRef | null;
};

export type SiteConfig = {
  company: { name: string; phone: string; phoneAlt: string; whatsapp: string; whatsappAlt: string; email: string; address: string };
  social: Record<'whatsapp' | 'whatsappAlt' | 'youtube' | 'instagram' | 'facebook' | 'tiktok' | 'x' | 'linkedin', string>;
  content: Record<string, string>;
  cloudinaryCloud: string;
  cfBeaconToken: string;
  visionEnabled: boolean;
};

export type Sale = {
  id: number;
  saleNumber: string;
  cashier: string | null;
  cashierId: string | null;
  customerName: string;
  customerPhone: string;
  subtotal: number;
  total: number;
  paymentMethod: 'cash' | 'mpesa';
  paymentStatus: 'pending' | 'confirmed' | 'failed';
  paymentReference: string;
  amountTendered: number | null;
  changeGiven: number | null;
  status: 'completed' | 'voided';
  notes: string;
  items: Array<{ productId: number | null; productName: string; unitPrice: number; quantity: number; lineTotal: number }>;
  itemCount: number;
  createdAt: string;
  confirmedAt: string | null;
  confirmedBy: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string;
};
