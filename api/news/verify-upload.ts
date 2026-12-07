import { verifyAndPersistUserUpload } from '../../server/newsPipeline/verifyUserUpload.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const authHeader = String(req.headers?.authorization || req.headers?.Authorization || '');
    const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

    const result = await verifyAndPersistUserUpload({
      userId: String(body.userId || '').trim(),
      accessToken,
      mediaType: body.mediaType,
      title: String(body.title || ''),
      bodyText: String(body.bodyText || ''),
      mediaUrl: body.mediaUrl || null,
      sourceUrl: body.sourceUrl || null,
      sourceName: body.sourceName || null,
      aiHint: Boolean(body.aiHint),
      fileData:
        body.fileData && typeof body.fileData === 'object' && body.fileData.base64
          ? {
              base64: String(body.fileData.base64),
              fileName: String(body.fileData.fileName || 'upload.bin'),
              contentType: body.fileData.contentType ? String(body.fileData.contentType) : undefined,
            }
          : null,
    });

    if (!result.ok) {
      res.status(result.status || 400).json(result);
      return;
    }

    res.status(200).json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Upload verification failed';
    res.status(500).json({ ok: false, error: message });
  }
}
