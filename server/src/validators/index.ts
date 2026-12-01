import { z } from 'zod';
import { ORDER_STATUSES } from '../models/Order.js';
import { PRODUCT_CATEGORIES, PRODUCT_STATUSES } from '../models/Product.js';
import { ROLES } from '../models/User.js';
import { TRAINING_STATUSES } from '../models/misc.js';
import { CROP_TYPES } from '../services/cropAi.js';

/**
 * Optional trimmed string; '' becomes undefined. The optional() must sit
 * INSIDE the preprocess: in Zod 4 an outer .optional() sees the raw '' and the
 * inner string() would then reject the undefined the preprocess produced -
 * which is exactly what every empty optional field of a real form sends.
 */
const str = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || undefined : v === null ? undefined : v),
    z.string().max(max, `Must be at most ${max} characters.`).optional(),
  );
const required = (max: number, message: string) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string({ error: message }).min(1, message).max(max));
// HTML checkboxes and multipart fields arrive as strings.
const boolish = z.preprocess((v) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1, z.boolean());
const email = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z.string({ error: 'Please enter your email address.' }).email('Please enter a valid email address.').max(120),
);
const phone = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() : v),
  z
    .string({ error: 'Please provide a phone number — we use it to arrange your orders.' })
    .min(1, 'Please provide a phone number — we use it to arrange your orders.')
    .max(20, 'That phone number is too long.')
    .refine((p) => p.replace(/\D/g, '').length >= 9, 'That phone number looks too short. Please enter a valid phone number.'),
);

export const registerSchema = z
  .object({
    username: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim() : v),
      z
        .string({ error: 'Please choose a username.' })
        .min(3, 'Username must be at least 3 characters.')
        .max(80)
        .regex(/^[A-Za-z0-9 ._-]+$/, 'Use only letters, numbers, spaces, dots, dashes and underscores.'),
    ),
    email,
    phone,
    password: z.string({ error: 'Please choose a password.' }).min(8, 'Password must be at least 8 characters.').max(200),
    confirmPassword: z.string(),
    // Anyone may sign up as a buyer or a farmer, never as staff.
    role: z.preprocess((v) => (v === 'farmer' ? 'farmer' : 'customer'), z.enum(['customer', 'farmer'])),
  })
  .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] });

export const loginSchema = z.object({
  username: required(120, 'Please enter your username or email.'),
  password: z.string({ error: 'Please enter your password.' }).min(1, 'Please enter your password.').max(200),
});

export const forgotSchema = z.object({
  method: z.enum(['email', 'phone']).default('email'),
  identifier: required(120, 'Please enter your email, username or phone number.'),
});

export const resetSchema = z
  .object({
    token: z.string().min(10).max(2000),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(200),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match.', path: ['confirmPassword'] });

export const adminResetRequestSchema = z
  .object({ identifier: str(120).optional(), contactPhone: str(20).optional() })
  .refine((d) => d.identifier || d.contactPhone, {
    message: 'Please tell us your username, email or phone so we can find your account.',
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Please enter your current password.'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters long.').max(200),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { message: 'New passwords do not match.', path: ['confirmPassword'] });

export const profileSchema = z.object({
  phone: str(20).optional(),
  location: str(120).optional(),
  bio: str(2000).optional(),
});

export const productListSchema = z.object({
  category: str(50).optional(),
  search: str(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).catch(1).default(1),
});

export const productFormSchema = z.object({
  name: required(120, 'Product name is required.'),
  description: str(5000).optional(),
  price: z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : Number(v)),
    z.number({ error: 'Please enter a valid price.' }).min(0, 'Please enter a valid price.').max(10_000_000),
  ),
  stock: z.preprocess((v) => (v === '' || v === undefined ? 0 : Number(v)), z.number().int().min(0).max(10_000_000).catch(0)),
  category: z.preprocess((v) => (v ? v : 'fruits'), z.enum(PRODUCT_CATEGORIES, { error: 'Choose a valid category.' })),
  subCategory: str(50).optional(),
  organic: boolish.default(false),
  featured: boolish.default(false),
  status: z.enum(PRODUCT_STATUSES).optional(),
  imageUrl: str(500).optional(),
});

export const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Please provide a valid rating (1-5).').max(5, 'Please provide a valid rating (1-5).'),
  comment: str(2000).optional(),
});

export const orderSchema = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number({ error: 'Please order at least 1 unit.' }).int().min(1, 'Please order at least 1 unit.').max(100000),
  deliveryAddress: required(500, 'Please provide a delivery address so we can deliver your order.'),
  deliveryPhone: required(20, 'Please provide a delivery phone number so we can reach you about your order.'),
  notes: str(2000).optional(),
  idempotencyKey: z.string().min(8).max(64).optional(),
});

export const trainingSchema = z.object({
  name: required(120, 'Please enter your name.'),
  email,
  phone: required(20, 'Please enter your phone number.'),
  sessionType: z.enum(['seedling', 'farming', 'marketing', 'dragon_fruit', 'avocado', 'other']).default('farming'),
  preferredDate: z.preprocess((v) => (v ? v : undefined), z.coerce.date().optional()),
  preferredTime: str(20).optional(),
  message: str(5000).optional(),
});

export const contactSchema = z.object({
  name: required(120, 'Please enter your name.'),
  email,
  phone: str(20).optional(),
  subject: str(200).optional(),
  message: required(5000, 'Please write your message.'),
});

export const diseaseSchema = z.object({
  cropType: z.preprocess((v) => (v ? v : 'general'), z.enum(CROP_TYPES)),
  symptoms: required(5000, 'Please describe the symptoms you are seeing.'),
});

export const climateSchema = z
  .object({ lat: z.coerce.number().optional(), lon: z.coerce.number().optional(), location: str(100).optional() })
  .refine((d) => (d.lat !== undefined && d.lon !== undefined) || d.location, {
    message: 'Provide either lat/lon or a location name.',
  });

export const replySchema = z.object({ reply: required(5000, 'Please enter a reply.') });
export const orderStatusSchema = z.object({ status: z.enum(ORDER_STATUSES, { error: 'Invalid status.' }) });
export const adminOrdersQuery = z.object({
  status: z.enum([...ORDER_STATUSES, 'all']).catch('all').default('all'),
  q: str(100).optional(),
  page: z.coerce.number().int().min(1).catch(1).default(1),
});
export const userMessageSchema = z.object({
  subject: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : 'Message from BioFarm Fruits'), z.string().max(200)),
  message: required(4000, 'Please enter a message.'),
  sendEmail: boolish.default(true),
  sendWhatsapp: boolish.default(false),
});
export const broadcastSchema = z.object({
  userId: str(40).optional(),
  title: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : 'Notification'), z.string().max(200)),
  message: required(4000, 'Please enter a message.'),
});
export const trainingStatusSchema = z.object({ status: z.enum(TRAINING_STATUSES) });
export const roleSchema = z.object({ role: z.enum(ROLES, { error: 'Invalid role.' }) });
export const batchSchema = z.object({
  batchNumber: z.preprocess((v) => (typeof v === 'string' ? v.trim().toUpperCase() : ''), z.string().max(20)),
});
export const createStaffSchema = z.object({
  username: required(80, 'Username, email and password are required.'),
  email,
  phone: str(20).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(200),
  role: z.enum(['admin', 'chief_admin', 'farmer', 'cashier']).catch('admin'),
});
export const testEmailSchema = z.object({ email: z.string().trim().email('Enter an email address to send to.') });

export const blogSchema = z.object({
  title: required(200, 'Title is required.'),
  body: z.preprocess((v) => (typeof v === 'string' ? v : ''), z.string().max(100_000)),
  published: boolish.default(false),
  imageUrl: str(500).optional(),
});

export const posCatalogueQuery = z.object({ search: str(100).optional(), category: str(50).optional() });
export const posCheckoutSchema = z.object({
  idempotencyKey: z.string({ error: 'That checkout could not be verified. Please try again.' }).min(8).max(64),
  cart: z
    .array(
      z.object({
        id: z.coerce.number().int().positive(),
        qty: z.coerce
          .number({ error: 'The cart contained an item with an invalid quantity.' })
          .int('The cart contained an item with an invalid quantity.')
          .min(1, 'Quantities must be at least 1.')
          .max(100000, 'A single line cannot exceed 100,000 units.'),
      }),
    )
    .min(1, 'Add at least one item before completing the sale.')
    .max(50, 'A single sale cannot contain more than 50 different items.'),
  paymentMethod: z.enum(['cash', 'mpesa'], { error: 'Choose a valid payment method.' }),
  // Cash: what the customer handed over (optional; the change is worked out).
  amountTendered: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce.number({ error: 'Enter the cash received as a number.' }).min(0).max(100000000).optional(),
  ),
  // M-Pesa: the transaction code from the customer's SMS (optional at the till).
  paymentReference: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toUpperCase() || undefined : v),
    z.string().regex(/^[A-Z0-9]{6,20}$/, 'Enter the M-Pesa transaction code (6-20 letters and digits).').optional(),
  ),
  customerName: str(120).optional(),
  customerPhone: str(20).optional(),
  notes: str(500).optional(),
});
export const posPaymentSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('confirm'),
    paymentReference: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
      z.string().regex(/^[A-Z0-9]{6,20}$/, 'Enter the M-Pesa transaction code (6-20 letters and digits).'),
    ),
  }),
  z.object({ action: z.literal('fail') }),
]);
export const posVoidSchema = z.object({ reason: z.string().trim().min(3, 'Please give a reason for voiding this sale.').max(500) });
export const posSalesQuery = z.object({ page: z.coerce.number().int().min(1).catch(1).default(1) });
export const posSummaryQuery = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined) });

export const reportIssueSchema = z.object({ note: str(1000).optional() });
export const clientErrorSchema = z.object({
  message: z.string().max(500),
  stack: z.string().max(6000).optional(),
  path: z.string().max(300),
});
