import { handleApi, sendJson } from '../src/apiHandler.js';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
    const rewrittenPath = url.searchParams.get('__path');
    const pathname = rewrittenPath ? rewrittenPath : url.pathname;
    await handleApi(req, res, pathname);
  } catch (err) {
    console.error('Vercel API error:', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
}
