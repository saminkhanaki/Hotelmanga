import { handleApi } from '../_lib/api.js';
export const onRequest = (ctx) => handleApi(ctx.request, ctx.env);
