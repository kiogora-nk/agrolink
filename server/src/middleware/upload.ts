import multer from 'multer';
import { MAX_UPLOAD_BYTES } from '../services/images.js';

/**
 * Multipart parsing for image uploads, held in memory (never written to the
 * container's ephemeral disk). Size and count are capped before any bytes
 * reach the image pipeline; the image service validates the content itself.
 */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 4, fields: 40, fieldSize: 64 * 1024 },
});

export type UploadedFile = Express.Multer.File;
