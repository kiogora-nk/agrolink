import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { env, isProd } from '../config/env.js';
import { logger } from '../config/logger.js';
import { logErrorReport } from '../services/errorReports.js';
import { HttpError } from '../utils/http.js';

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { message: 'Not found.', code: 'not_found' } });
}

/** Connection-level failures: the database is down, not the request wrong. */
function isDbUnavailable(err: unknown): boolean {
  const name = (err as Error)?.name || '';
  return (
    name === 'MongoServerSelectionError' ||
    name === 'MongoNetworkError' ||
    name === 'MongoNetworkTimeoutError' ||
    name === 'MongoNotConnectedError' ||
    name === 'MongooseServerSelectionError' ||
    /buffering timed out|before initial connection is complete|Client must be connected/i.test((err as Error)?.message || '')
  );
}

/**
 * Central error handler. Known errors get their own status and a message safe
 * to show. Unknown errors are logged, recorded in the Error Console with a
 * reference code, and answered with a generic message - stack traces never
 * reach the browser. A dead database answers 503 + Retry-After, and is not
 * written to the (unreachable) database.
 */
export async function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;

  if (err instanceof HttpError) {
    if (err.status >= 500) logger.error({ err: err.message, path: req.path }, 'HttpError');
    return res.status(err.status).json({ error: { message: err.message, code: err.code, details: err.details } });
  }
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    const first = Object.values(fields)[0] || 'Please check the form and try again.';
    return res.status(400).json({ error: { message: first, code: 'validation', fields } });
  }
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE' ? 'That picture is larger than 16 MB. Please choose a smaller one.' : 'The upload could not be read.';
    return res.status(400).json({ error: { message, code: 'upload' } });
  }
  if ((err as { type?: string })?.type === 'entity.too.large') {
    return res.status(413).json({ error: { message: 'That request is too large.', code: 'too_large' } });
  }
  if ((err as { type?: string })?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { message: 'The request could not be read.', code: 'bad_json' } });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(404).json({ error: { message: 'Not found.', code: 'not_found' } });
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const first = Object.values(err.errors)[0]?.message || 'Invalid data.';
    return res.status(400).json({ error: { message: first, code: 'validation' } });
  }
  if (isDbUnavailable(err)) {
    logger.warn({ err: (err as Error).message, path: req.path }, 'Database unavailable');
    res.set('Retry-After', '120').set('Cache-Control', 'no-store');
    return res.status(503).json({
      error: {
        message: 'Our service is temporarily unavailable. Please try again in a few minutes.',
        code: 'db_unavailable',
      },
    });
  }

  const e = err as Error;
  logger.error({ err: e?.message, stack: e?.stack, path: req.path, method: req.method }, 'Unhandled error');
  const reference = await logErrorReport({
    path: req.originalUrl || req.path,
    method: req.method,
    errorType: e?.name || 'Error',
    detail: (e?.stack || String(err)).slice(0, 8000),
    user: req.user?._id ?? null,
  });
  res.status(500).json({
    error: {
      message: 'Something went wrong on our side. Our team has been notified.',
      code: 'server_error',
      reference,
      ...(isProd || env.NODE_ENV === 'test' ? {} : { debug: e?.message }),
    },
  });
}
