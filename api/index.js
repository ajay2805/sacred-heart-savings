import { handleApi, sendJson } from '../src/apiHandler.js';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
    await handleApi(req, res, url.pathname);
  } catch (err) {
    console.error('Vercel API error:', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
}
