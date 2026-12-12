import { runLiveSearchSync } from '../../server/newsPipeline/searchSync.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const query = String(body.query ?? req.query?.q ?? req.query?.query ?? '').trim();
    if (!query) {
      res.status(400).json({ ok: false, error: 'Search query is required' });
      return;
    }
    const maxItemsRaw = body.maxItems ?? req.query?.maxItems;
    const maxItems = maxItemsRaw ? Math.max(10, Math.min(100, Number(maxItemsRaw))) : 100;

    const result = await runLiveSearchSync(query, maxItems);
    res.status(200).json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Live search sync failed';
    res.status(500).json({ ok: false, error: message });
  }
}
