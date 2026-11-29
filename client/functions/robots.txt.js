import { proxyToApi } from './_lib/edge.js';

export const onRequest = (context) => proxyToApi(context, { cacheSeconds: 86400 });
