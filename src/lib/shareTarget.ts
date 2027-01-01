import { Capacitor } from '@capacitor/core';

export interface SharedMediaItem {
  name: string;
  mimeType: string;
  size: number;
  path?: string;
  previewUrl?: string;
  file?: File;
}

export interface SharedPayload {
  subject?: string;
  text?: string;
  files: SharedMediaItem[];
  receivedAt: number;
}

const SESSION_KEY = 'averia.share_target.payload';
let memorySharePayload: SharedPayload | null = null;
let memoryAiHandoffPayload: SharedPayload | null = null;

export function savePendingSharePayload(payload: SharedPayload) {
  memorySharePayload = payload;
  try {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        subject: payload.subject || '',
        text: payload.text || '',
        receivedAt: payload.receivedAt,
        files: payload.files.map((f) => ({
          name: f.name,
          mimeType: f.mimeType,
          size: f.size,
          path: f.path,
        })),
      }),
    );
  } catch {}
}

export function getPendingSharePayload(): SharedPayload | null {
  if (memorySharePayload) return memorySharePayload;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      subject: parsed.subject || '',
      text: parsed.text || '',
      receivedAt: parsed.receivedAt || Date.now(),
      files: Array.isArray(parsed.files) ? parsed.files : [],
    };
  } catch {
    return null;
  }
}

export function clearPendingSharePayload() {
  memorySharePayload = null;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {}
}

export function saveAveriaAIShareHandoff(payload: SharedPayload) {
  memoryAiHandoffPayload = payload;
}

export function consumeAveriaAIShareHandoff(): SharedPayload | null {
  const out = memoryAiHandoffPayload;
  memoryAiHandoffPayload = null;
  return out;
}

/**
 * Loads a share payload from a Capacitor deep link:
 *   com.averia.ai://share-target?payload=/data/user/0/.../payload.json
 *   or ?text=...&subject=...
 */
export async function loadNativeSharePayloadFromUrl(rawUrl: string): Promise<SharedPayload | null> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.host !== 'share-target' && !parsed.pathname.includes('share-target')) {
      return null;
    }

    const payloadPath = parsed.searchParams.get('payload');
    const inlineText = parsed.searchParams.get('text') || '';
    const inlineSubject = parsed.searchParams.get('subject') || '';

    let text = inlineText;
    let subject = inlineSubject;
    const files: SharedMediaItem[] = [];

    if (payloadPath) {
      const jsonUrl = Capacitor.convertFileSrc(payloadPath);
      const res = await fetch(jsonUrl);
      if (res.ok) {
        const data = await res.json();
        text = typeof data.text === 'string' ? data.text : text;
        subject = typeof data.subject === 'string' ? data.subject : subject;
        const rawFiles = Array.isArray(data.files) ? data.files : [];
        for (const rf of rawFiles) {
          if (!rf?.path) continue;
          try {
            const fileSrc = Capacitor.convertFileSrc(rf.path);
            const fRes = await fetch(fileSrc);
            if (!fRes.ok) continue;
            const blob = await fRes.blob();
            const mimeType = rf.mimeType || blob.type || 'application/octet-stream';
            const fileName = rf.name || `shared-${Date.now()}`;
            const file = new File([blob], fileName, { type: mimeType });
            const previewUrl =
              mimeType.startsWith('image/') || mimeType.startsWith('video/')
                ? URL.createObjectURL(file)
                : undefined;
            files.push({
              name: fileName,
              mimeType,
              size: file.size || rf.size || 0,
              path: rf.path,
              previewUrl,
              file,
            });
          } catch {}
        }
      }
    }

    const payload: SharedPayload = {
      subject,
      text,
      files,
      receivedAt: Date.now(),
    };
    savePendingSharePayload(payload);
    return payload;
  } catch {
    return null;
  }
}
