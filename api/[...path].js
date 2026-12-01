import { handleApi, sendJson } from '../src/apiHandler.js';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
    let pathname = url.pathname;

    // Vercel catch-all parameter fallback if req.url was stripped
    if (req.query && req.query.path !== undefined) {
      const segs = Array.isArray(req.query.path)
        ? req.query.path
        : String(req.query.path).split('/').filter(Boolean);
      if (segs.length > 0) {
        pathname = '/api/' + segs.join('/');
      }
    }

    await handleApi(req, res, pathname);
  } catch (err) {
    console.error('Vercel API error:', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
}
