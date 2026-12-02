import { verifyGenesisProjectFiles } from '../../server/genesisVerify.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, errors: [{ file: 'request', line: 1, message: 'Method not allowed', rule: 'method' }] });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const files = Array.isArray(body.files) ? body.files : [];
    const result = await verifyGenesisProjectFiles(files, body.manifest);
    res.status(200).json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Verification failed';
    res.status(400).json({
      ok: false,
      errors: [{ file: 'unknown', line: 1, message, rule: 'verify-exception' }],
    });
  }
}
