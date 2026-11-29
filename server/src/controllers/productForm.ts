import type { z } from 'zod';
import type { ProductDoc } from '../models/Product.js';
import { saveUploadedImage, type IncomingFile } from '../services/images.js';
import { badRequest } from '../utils/http.js';
import type { productFormSchema } from '../validators/index.js';

/** Populate a product from the submitted form (shared by farmer + admin). */
export async function applyProductForm(
  product: ProductDoc,
  body: z.infer<typeof productFormSchema>,
  file: IncomingFile | undefined,
  allowStatus: boolean,
) {
  product.name = body.name;
  product.description = body.description || '';
  product.price = body.price;
  product.category = body.category;
  product.subCategory = body.subCategory || undefined;
  product.organic = body.organic;
  product.stock = body.stock;

  const saved = await saveUploadedImage(file);
  if (saved) {
    product.image = saved.ref;
  } else if (body.imageUrl) {
    let url = body.imageUrl;
    // People paste links without the scheme; that would be a broken path.
    if (!/^https?:\/\//i.test(url)) {
      if (!url.includes('.') || url.includes(' ')) {
        throw badRequest('Please paste a full image link starting with https:// (or upload an image file instead).');
      }
      url = `https://${url}`;
    }
    if (url.startsWith('http://')) url = 'https://' + url.slice(7);
    product.image = url;
  }
  if (allowStatus) {
    product.featured = body.featured;
    if (body.status) product.status = body.status;
  }
}
