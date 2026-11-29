import { proxyToApi } from '../_lib/edge.js';

// /api/* -> the Express API on Render (same origin for the browser).
export const onRequest = (context) => proxyToApi(context);
