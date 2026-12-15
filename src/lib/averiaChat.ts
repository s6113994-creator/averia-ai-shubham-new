import { supabase } from '@/integrations/supabase/client';

const SUPABASE_BASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://qhmxmwigvexyxvklukns.supabase.co';
const CHAT_URL = `${SUPABASE_BASE_URL.replace(/\/+$/, '')}/functions/v1/averia-ai`;

/** One-shot helper around the streaming averia-ai edge function. Returns full text. */
export async function askAveria(messages: { role: string; content: string }[]): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify({ messages }),
  });
  if (res.status === 429) throw new Error('Averia is rate limited — try again in a moment.');
  if (res.status === 402) throw new Error('AI credits exhausted. Add credits to continue.');
  if (!res.ok || !res.body) throw new Error('Averia AI is unavailable right now.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '', out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (payload === '[DONE]') continue;
      try { out += JSON.parse(payload)?.choices?.[0]?.delta?.content ?? ''; } catch { /* partial */ }
    }
  }
  return out.trim();
}

/** Streams a reply, invoking onDelta for each token chunk. */
export async function streamAveria(
  messages: { role: string; content: string }[],
  onDelta: (chunk: string) => void,
): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify({ messages }),
  });
  if (res.status === 429) throw new Error('Averia is rate limited — try again in a moment.');
  if (res.status === 402) throw new Error('AI credits exhausted. Add credits to continue.');
  if (!res.ok || !res.body) throw new Error('Averia AI is unavailable right now.');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const delta = JSON.parse(payload)?.choices?.[0]?.delta?.content;
        if (delta) onDelta(delta);
      } catch { /* partial frame */ }
    }
  }
}

export interface UpiQrDetails {
  upiId: string;
  registeredName: string;
}

/** Extracts the payment address and registered name from a decoded UPI QR payload. */
export function extractUpiDetails(payload: string): UpiQrDetails | null {
  try {
    const decoded = decodeURIComponent(payload.trim());
    if (!decoded.toLowerCase().startsWith('upi://pay')) return null;
    const query = decoded.split('?')[1] ?? '';
    const params = new URLSearchParams(query);
    const upiId = params.get('pa')?.trim() ?? '';
    const registeredName = params.get('pn')?.trim() ?? '';
    if (!upiId || !registeredName) return null;
    return { upiId, registeredName };
  } catch {
    return null;
  }
}

/** Uses the browser QR detector when available, then applies the same UPI parser. */
export async function decodeUpiQrFile(file: File): Promise<UpiQrDetails | null> {
  const BarcodeDetector = (window as typeof window & {
    BarcodeDetector?: new (options?: { formats?: string[] }) => {
      detect: (source: ImageBitmap) => Promise<Array<{ rawValue?: string }>>;
    };
  }).BarcodeDetector;
  if (!BarcodeDetector || typeof createImageBitmap !== 'function') return null;

  try {
    const bitmap = await createImageBitmap(file);
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    const codes = await detector.detect(bitmap);
    bitmap.close();
    const payload = codes.map(code => code.rawValue ?? '').find(Boolean);
    return payload ? extractUpiDetails(payload) : null;
  } catch {
    return null;
  }
}

function getPinnedConvStorageKey(userId: string | undefined, environment: 'personal' | 'joint'): string {
  return `averia.pinned_convs.v1.${userId || 'guest'}.${environment}`;
}

export function getPinnedConvIds(userId: string | undefined, environment: 'personal' | 'joint'): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getPinnedConvStorageKey(userId, environment));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function togglePinnedConvId(
  userId: string | undefined,
  environment: 'personal' | 'joint',
  convId: string,
): string[] {
  const current = getPinnedConvIds(userId, environment);
  const next = current.includes(convId) ? current.filter((id) => id !== convId) : [convId, ...current];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getPinnedConvStorageKey(userId, environment), JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('averia:conv-changed'));
    } catch {}
  }
  return next;
}

export function removePinnedConvId(
  userId: string | undefined,
  environment: 'personal' | 'joint',
  convId: string,
): void {
  const current = getPinnedConvIds(userId, environment);
  if (!current.includes(convId)) return;
  const next = current.filter((id) => id !== convId);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getPinnedConvStorageKey(userId, environment), JSON.stringify(next));
    } catch {}
  }
}

export async function renameScopedConversation(params: {
  convId: string;
  title: string;
  isJoint: boolean;
}): Promise<boolean> {
  const cleanTitle = params.title.trim();
  if (!cleanTitle) return false;
  const table = params.isJoint ? 'shared_ai_conversations' : 'ai_conversations';
  const { error } = await supabase.from(table).update({ title: cleanTitle }).eq('id', params.convId);
  if (error) return false;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('averia:conv-changed'));
  }
  return true;
}

export async function deleteScopedConversation(params: {
  convId: string;
  userId?: string;
  isJoint: boolean;
}): Promise<boolean> {
  const environment: 'personal' | 'joint' = params.isJoint ? 'joint' : 'personal';
  if (params.isJoint) {
    await supabase.from('shared_ai_messages').delete().eq('conversation_id', params.convId);
    const { error } = await supabase.from('shared_ai_conversations').delete().eq('id', params.convId);
    if (error) return false;
  } else {
    const { error } = await supabase.from('ai_conversations').delete().eq('id', params.convId);
    if (error) return false;
  }
  removePinnedConvId(params.userId, environment, params.convId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('averia:conv-changed'));
  }
  return true;
}

export interface ScopedProjectRecord {
  id: string;
  title: string | null;
  created_at: string;
  content: string | null;
  metadata: Record<string, unknown> | null;
  environment_context: string | null;
}

function getLocalProjectIndexKey(userId: string | undefined, environment: 'personal' | 'joint'): string {
  return `averia.projects.v1.${userId || 'guest'}.${environment}`;
}

function readLocalProjects(userId: string | undefined, environment: 'personal' | 'joint'): ScopedProjectRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getLocalProjectIndexKey(userId, environment));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalProjects(
  userId: string | undefined,
  environment: 'personal' | 'joint',
  records: ScopedProjectRecord[],
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getLocalProjectIndexKey(userId, environment), JSON.stringify(records.slice(0, 60)));
  } catch {
    // Ignore storage quota errors
  }
}

function getProjectDedupeKey(project: ScopedProjectRecord): string {
  const meta = project.metadata || {};
  const folderName = typeof meta.folder_name === 'string' ? meta.folder_name.trim().toLowerCase() : '';
  const projectId = typeof meta.project_id === 'string' ? meta.project_id.trim() : '';
  if (meta.local_folder && folderName) return `folder:${folderName}`;
  if (projectId) return `proj:${projectId}`;
  return `id:${project.id}`;
}

export function upsertLocalProjectIndex(
  userId: string | undefined,
  environment: 'personal' | 'joint',
  project: ScopedProjectRecord,
): ScopedProjectRecord[] {
  const existing = readLocalProjects(userId, environment);
  const targetKey = getProjectDedupeKey(project);
  const filtered = existing.filter((item) => item.id !== project.id && getProjectDedupeKey(item) !== targetKey);
  const next = [project, ...filtered].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  writeLocalProjects(userId, environment, next);
  return next;
}

export async function loadScopedProjects(params: {
  userId?: string;
  environment: 'personal' | 'joint';
}): Promise<ScopedProjectRecord[]> {
  const { userId, environment } = params;
  const localRecords = readLocalProjects(userId, environment);
  if (!userId) return localRecords;

  try {
    let query = supabase
      .from('vault_items')
      .select('id, title, created_at, content, metadata, environment_context')
      .eq('vault_type', 'agentic')
      .eq('kind', 'project')
      .order('created_at', { ascending: false })
      .limit(60);

    if (environment !== 'joint') {
      query = query.eq('user_id', userId);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) {
      return localRecords;
    }

    const remoteRecords = (data as ScopedProjectRecord[]).filter(
      (project) => (project.environment_context || 'personal') === environment,
    );

    const mergedMap = new Map<string, ScopedProjectRecord>();
    for (const remote of remoteRecords) {
      mergedMap.set(getProjectDedupeKey(remote), remote);
    }
    for (const local of localRecords) {
      const key = getProjectDedupeKey(local);
      const existing = mergedMap.get(key);
      if (!existing) {
        mergedMap.set(key, local);
      } else {
        mergedMap.set(key, {
          ...existing,
          title: existing.title || local.title,
          content: existing.content || local.content,
          metadata: {
            ...(local.metadata || {}),
            ...(existing.metadata || {}),
          },
        });
      }
    }

    return Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
  } catch {
    return localRecords;
  }
}

export async function persistScopedProject(params: {
  userId?: string;
  environment: 'personal' | 'joint';
  projectKey: string;
  title: string;
  content: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const { userId, environment, projectKey, title, content, metadata = {} } = params;
  const nowIso = new Date().toISOString();
  const fullMetadata: Record<string, unknown> = {
    ...metadata,
    project_id: projectKey,
    updated_at: nowIso,
  };

  const localRecord: ScopedProjectRecord = {
    id: projectKey,
    title,
    created_at: nowIso,
    content: content.slice(0, 4000),
    metadata: fullMetadata,
    environment_context: environment,
  };
  upsertLocalProjectIndex(userId, environment, localRecord);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('averia:vault-changed'));
  }

  if (!userId) return;

  try {
    const { data: existingRows } = await supabase
      .from('vault_items')
      .select('id, metadata')
      .eq('user_id', userId)
      .eq('vault_type', 'agentic')
      .eq('kind', 'project')
      .order('created_at', { ascending: false })
      .limit(50);

    const folderName = typeof fullMetadata.folder_name === 'string' ? fullMetadata.folder_name.trim().toLowerCase() : '';
    const match = (existingRows || []).find((row: any) => {
      const meta = (row?.metadata || {}) as Record<string, unknown>;
      if (meta.project_id === projectKey) return true;
      if (fullMetadata.local_folder && folderName && typeof meta.folder_name === 'string') {
        return meta.folder_name.trim().toLowerCase() === folderName;
      }
      return false;
    });

    if (match?.id) {
      await supabase
        .from('vault_items')
        .update({
          title,
          content: content.slice(0, 4000),
          metadata: { ...((match.metadata as Record<string, unknown>) || {}), ...fullMetadata } as any,
        })
        .eq('id', match.id);
    } else {
      await supabase.from('vault_items').insert({
        user_id: userId,
        vault_type: 'agentic',
        kind: 'project',
        title,
        content: content.slice(0, 4000),
        media_url: null,
        environment_context: environment,
        metadata: fullMetadata as any,
      });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('averia:vault-changed'));
    }
  } catch {
    // Local index already persisted above
  }
}
