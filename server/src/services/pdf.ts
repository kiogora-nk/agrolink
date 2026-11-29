import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { company } from './company.js';
import { fmtDate, money, titleCase } from '../utils/text.js';

/**
 * Receipts, customer monthly statements and the chief-admin system report
 * (PDF + CSV). Same content and brand palette as the reportlab originals.
 */
const SLATE_DARK = '#1e293b';
const AMBER = '#d97706';
const SLATE_LIGHT = '#f1f5f9';
const MUTED = '#64748b';
const GRID = '#cbd5e1';

export type OrderLike = {
  num: number;
  orderNumber?: string | null;
  receiptNumber?: string | null;
  createdAt?: Date | null;
  status: string;
  quantity?: number | null;
  totalPrice?: number | null;
  unitPrice?: number | null;
  productName?: string | null;
  deliveryAddress?: string | null;
  deliveryPhone?: string | null;
  user?: { username?: string; email?: string } | null;
};

function render(build: (doc: PDFKit.PDFDocument) => void | Promise<void>, title: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    Promise.resolve(build(doc))
      .then(() => doc.end())
      .catch(reject);
  });
}

function header(doc: PDFKit.PDFDocument) {
  const c = company();
  const top = doc.y;
  let textX = doc.page.margins.left;
  if (c.logoPath) {
    try {
      doc.image(c.logoPath, textX, top, { height: 54 });
      textX += 90;
    } catch {
      /* a broken logo must not kill the document */
    }
  }
  doc.fillColor(SLATE_DARK).font('Helvetica-Bold').fontSize(20).text(c.name, textX, top);
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(c.address || '', textX).text(`Phone: ${c.phone}`, textX);
  doc.x = doc.page.margins.left;
  doc.y = Math.max(doc.y, top + 60) + 10;
}

function heading(doc: PDFKit.PDFDocument, text: string) {
  doc.moveDown(0.4).fillColor(SLATE_DARK).font('Helvetica-Bold').fontSize(14).text(text);
  doc.moveDown(0.3);
}

function small(doc: PDFKit.PDFDocument, text: string) {
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(text);
}

function normal(doc: PDFKit.PDFDocument, text: string) {
  doc.fillColor('#000').font('Helvetica').fontSize(10).text(text);
}

/** A simple striped table with a dark header row; right-aligns columns > 0. */
function table(doc: PDFKit.PDFDocument, rows: string[][], widths: number[], headerBg = SLATE_DARK) {
  const x0 = doc.page.margins.left;
  const pad = 4;
  doc.fontSize(9);
  const drawRow = (row: string[], i: number) => {
    const isHeader = i === 0;
    doc.font(isHeader ? 'Helvetica-Bold' : 'Helvetica');
    const heights = row.map((cell, j) => doc.heightOfString(cell, { width: widths[j] - pad * 2 }));
    const h = Math.max(...heights) + pad * 2;
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
    const y = doc.y;
    const total = widths.reduce((a, b) => a + b, 0);
    doc.rect(x0, y, total, h).fill(isHeader ? headerBg : i % 2 === 0 ? SLATE_LIGHT : '#ffffff');
    let x = x0;
    row.forEach((cell, j) => {
      doc
        .fillColor(isHeader ? '#ffffff' : '#000000')
        .text(cell, x + pad, y + pad, { width: widths[j] - pad * 2, align: j === 0 ? 'left' : 'right' });
      doc.rect(x, y, widths[j], h).lineWidth(0.5).strokeColor(GRID).stroke();
      x += widths[j];
    });
    doc.x = x0;
    doc.y = y + h;
  };
  rows.forEach(drawRow);
  doc.moveDown(0.8);
}

export function receiptQrText(order: OrderLike): string {
  const c = company();
  return [
    c.name,
    `Receipt: ${order.receiptNumber || order.num}`,
    `Order: ${order.orderNumber || order.num}`,
    `Date: ${fmtDate(order.createdAt, true)}`,
    `Customer: ${order.user?.username || '-'}`,
    `Item: ${order.productName || 'N/A'} x ${order.quantity || 1}`,
    `Total: KES ${money(order.totalPrice)}`,
    `Status: ${titleCase(order.status)}`,
  ].join('\n');
}

export async function receiptQrDataUri(order: OrderLike): Promise<string | null> {
  try {
    return await QRCode.toDataURL(receiptQrText(order), { margin: 2, scale: 6 });
  } catch {
    return null;
  }
}

export function receiptPdf(order: OrderLike): Promise<Buffer> {
  const c = company();
  const ref = order.receiptNumber || String(order.num);
  return render(async (doc) => {
    header(doc);
    heading(doc, `RECEIPT #${ref}`);
    small(doc, `Date: ${fmtDate(order.createdAt, true)}    Order: ${order.orderNumber || order.num}    Status: ${titleCase(order.status)}`);
    normal(doc, `Customer: ${order.user?.username || '-'} (${order.user?.email || '-'})`);
    if (order.deliveryAddress) {
      normal(doc, `Deliver to: ${order.deliveryAddress}${order.deliveryPhone ? ` · ${order.deliveryPhone}` : ''}`);
    }
    doc.moveDown();
    const qty = order.quantity || 1;
    const unit = order.unitPrice ?? (order.totalPrice || 0) / qty;
    table(
      doc,
      [
        ['Item', 'Quantity', 'Unit Price', 'Total'],
        [order.productName || 'Product', String(qty), `KES ${money(unit)}`, `KES ${money(order.totalPrice)}`],
      ],
      [245, 72, 100, 100],
    );
    heading(doc, `Total: KES ${money(order.totalPrice)}`);
    doc.moveDown();
    normal(doc, 'Thank you for shopping with us!');
    small(doc, `${c.name} · ${c.email}`);
    try {
      const png = await QRCode.toBuffer(receiptQrText(order), { margin: 2, scale: 6 });
      doc.moveDown();
      const size = 80;
      const x = (doc.page.width - size) / 2;
      doc.image(png, x, doc.y, { width: size });
      doc.y += size + 4;
      doc.fillColor(MUTED).fontSize(9).text('Scan to check receipt details', { align: 'center' });
    } catch {
      /* a QR failure must not kill the receipt */
    }
  }, `Receipt ${ref}`);
}

export function customerMonthlyPdf(user: { username: string; email: string }, orders: OrderLike[], monthLabel: string): Promise<Buffer> {
  const c = company();
  return render((doc) => {
    header(doc);
    heading(doc, `Monthly Order Statement — ${monthLabel}`);
    normal(doc, `Customer: ${user.username} (${user.email})`);
    doc.moveDown();
    let total = 0;
    const rows = [['Date', 'Receipt', 'Item', 'Qty', 'Total', 'Status']];
    for (const o of orders) {
      total += o.totalPrice || 0;
      rows.push([
        fmtDate(o.createdAt),
        o.receiptNumber || String(o.num),
        (o.productName || 'Product').slice(0, 30),
        String(o.quantity || 1),
        `KES ${money(o.totalPrice)}`,
        titleCase(o.status),
      ]);
    }
    rows.push(['', '', '', '', `KES ${money(total)}`, 'TOTAL']);
    table(doc, rows, [62, 80, 160, 36, 85, 72]);
    normal(doc, `You placed ${orders.length} order(s) totalling KES ${money(total)} in ${monthLabel}. Thank you for shopping with ${c.name}!`);
  }, `Monthly statement ${monthLabel}`);
}

export type MonthlyStats = {
  orders: number;
  revenue: number;
  delivered: number;
  cancelled: number;
  newUsers: number;
  customersWithOrders: number;
  topProduct: string | null;
};

export function systemMonthlyPdf(stats: MonthlyStats, orders: OrderLike[], monthLabel: string): Promise<Buffer> {
  return render((doc) => {
    header(doc);
    heading(doc, `Monthly System Report — ${monthLabel}`);
    small(doc, `Generated ${fmtDate(new Date(), true)} UTC`);
    doc.moveDown();
    table(
      doc,
      [
        ['Metric', 'Value'],
        ['Orders placed', String(stats.orders)],
        ['Revenue (KES)', money(stats.revenue)],
        ['Orders delivered', String(stats.delivered)],
        ['Orders cancelled', String(stats.cancelled)],
        ['New users', String(stats.newUsers)],
        ['Active customers with orders', String(stats.customersWithOrders)],
        ['Top product', stats.topProduct || '-'],
      ],
      [230, 170],
      AMBER,
    );
    heading(doc, 'All Orders');
    const rows = [['Date', 'Receipt', 'Customer', 'Item', 'Qty', 'Total', 'Status']];
    for (const o of orders) {
      rows.push([
        fmtDate(o.createdAt),
        o.receiptNumber || String(o.num),
        o.user?.username || '-',
        (o.productName || 'Product').slice(0, 24),
        String(o.quantity || 1),
        `KES ${money(o.totalPrice)}`,
        titleCase(o.status),
      ]);
    }
    table(doc, rows, [55, 75, 80, 125, 30, 80, 55]);
    if (!orders.length) normal(doc, 'No orders this month.');
  }, `System report ${monthLabel}`);
}

const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formula injection from user-entered text.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function systemMonthlyCsv(orders: OrderLike[], stats: MonthlyStats, monthLabel: string): Buffer {
  const lines: unknown[][] = [
    [`${company().name} — Monthly Orders ${monthLabel}`],
    [],
    ['Date', 'Receipt #', 'Order #', 'Customer', 'Email', 'Item', 'Quantity', 'Unit Price', 'Total', 'Status', 'Delivery Phone', 'Delivery Address'],
  ];
  let total = 0;
  for (const o of orders) {
    total += o.totalPrice || 0;
    const qty = o.quantity || 1;
    lines.push([
      fmtDate(o.createdAt, true),
      o.receiptNumber || '',
      o.orderNumber || o.num,
      o.user?.username || '',
      o.user?.email || '',
      o.productName || 'Product',
      qty,
      (o.unitPrice ?? (o.totalPrice || 0) / qty).toFixed(2),
      (o.totalPrice || 0).toFixed(2),
      o.status,
      o.deliveryPhone || '',
      o.deliveryAddress || '',
    ]);
  }
  lines.push([], ['', '', '', '', '', '', 'TOTAL', '', total.toFixed(2)], [], ['Summary']);
  lines.push(
    ['Orders', stats.orders],
    ['Revenue (KES)', stats.revenue],
    ['Delivered', stats.delivered],
    ['Cancelled', stats.cancelled],
    ['New users', stats.newUsers],
    ['Customers with orders', stats.customersWithOrders],
  );
  return Buffer.from('﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), 'utf8');
}
