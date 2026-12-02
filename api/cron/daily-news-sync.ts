import { cleanEnvValue, getAdminSupabaseClient } from '../../server/newsPipeline/envKeys.js';
import { runDailyNewsSync } from '../../server/newsPipeline/runDailySync.js';
import type { IngestionBase } from '../../server/newsPipeline/types.js';

export const config = {
  maxDuration: 60,
};

const ADMIN_EMAIL = 's6113994@gmail.com';

async function isAuthorizedRequest(req: any): Promise<boolean> {
  const cronSecret = cleanEnvValue(process.env.CRON_SECRET);
  const authHeader = String(req.headers?.authorization || req.headers?.Authorization || '').trim();
  const cronHeader = cleanEnvValue(String(req.headers?.['x-cron-secret'] || ''));
  const querySecret = cleanEnvValue(String(req.query?.secret || ''));

  if (cronSecret) {
    if (authHeader === `Bearer ${cronSecret}` || cronHeader === cronSecret || querySecret === cronSecret) {
      return true;
    }
  }

  // Allow authenticated Admin user JWT for manual/admin trigger from AdminVault
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const supabase = getAdminSupabaseClient();
    if (supabase && token) {
      try {
        const { data } = await supabase.auth.getUser(token);
        if (data?.user?.email === ADMIN_EMAIL) return true;
        if (data?.user?.id) {
          const { data: roleRow } = await supabase
            .from('user_roles')
            .select('role')
            .eq('user_id', data.user.id)
            .eq('role', 'admin')
            .maybeSingle();
          if (roleRow) return true;
        }
      } catch {
        // invalid JWT
      }
    }
  }

  return false;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-cron-secret');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const authorized = await isAuthorizedRequest(req);
  if (!authorized) {
    res.status(401).json({ ok: false, error: 'Unauthorized: valid CRON_SECRET or admin session required' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const targetTotalRaw = body.targetTotal ?? req.query?.targetTotal;
    const targetTotal = targetTotalRaw ? Math.max(10, Math.min(600, Number(targetTotalRaw))) : 400;
    const skipAi = body.skipAi === true || req.query?.skipAi === 'true';
    const dryRun = body.dryRun === true || req.query?.dryRun === 'true';
    const maxAiItemsPerRun = body.maxAiItemsPerRun ? Number(body.maxAiItemsPerRun) : undefined;
    const bases = Array.isArray(body.bases) ? (body.bases as IngestionBase[]) : undefined;

    const report = await runDailyNewsSync({
      targetTotal,
      skipAi,
      dryRun,
      maxAiItemsPerRun,
      bases,
    });

    res.status(200).json(report);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Daily news sync failed';
    res.status(500).json({ ok: false, error: message });
  }
}
