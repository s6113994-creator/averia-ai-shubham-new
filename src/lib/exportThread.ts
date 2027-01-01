/** Thread export utilities: password-encrypted JSON and printable PDF. */

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function escapeHtml(value: string): string {
  return String(value ?? '').replace(/[<>&"']/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return c;
    }
  });
}

async function deriveKey(password: string, salt: BufferSource) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 150_000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
}

/** AES-256-GCM encrypted JSON archive — needs the password to open. */
export async function exportEncryptedJson(name: string, data: unknown, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const key = await deriveKey(password, salt);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(data, null, 2)),
  );
  const b64 = (b: ArrayBuffer | Uint8Array) =>
    btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
  const envelope = {
    format: 'averia-encrypted-thread-v1',
    algorithm: 'AES-256-GCM / PBKDF2-SHA256 150k',
    salt: b64(salt),
    iv: b64(iv),
    payload: b64(cipher),
  };
  download(`${name}.averia.json`, new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' }));
}

/** Opens a print-ready transcript; waits for full render before calling window.print(). */
export function exportPrintablePdf(title: string, rows: { who: string; when: string; body: string }[]) {
  const safeTitle = escapeHtml(title);
  const rowsHtml = rows.length
    ? rows
        .map(
          (r) =>
            `<div class="row">
              <div class="row-head">
                <span class="who">${escapeHtml(r.who)}</span>
                <span class="when">${escapeHtml(r.when)}</span>
              </div>
              <div class="body">${escapeHtml(r.body || '[Media attachment]')}</div>
            </div>`,
        )
        .join('')
    : '<p class="empty">No messages in this conversation yet.</p>';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: #fff; color: #111; padding: 32px; margin: 0; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .meta { font-size: 11px; color: #555; margin-bottom: 20px; border-bottom: 2px solid #e5e7eb; padding-bottom: 10px; }
    .row { border-bottom: 1px solid #e5e7eb; padding: 10px 0; page-break-inside: avoid; }
    .row-head { margin-bottom: 3px; }
    .who { font-size: 12px; font-weight: 700; color: #111; }
    .when { font-size: 10px; color: #666; margin-left: 8px; }
    .body { font-size: 12px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; color: #222; }
    .empty { font-size: 13px; color: #666; font-style: italic; }
    @media print { body { padding: 16px; } }
  </style>
</head>
<body>
  <h1>${safeTitle}</h1>
  <div class="meta">Exported from Averia AI &middot; ${escapeHtml(new Date().toLocaleString())} &middot; ${rows.length} messages</div>
  ${rowsHtml}
</body>
</html>`;

  const w = window.open('', '_blank', 'width=860,height=720');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();

  const triggerPrint = () => {
    try {
      w.focus();
      w.requestAnimationFrame(() => {
        setTimeout(() => {
          try { w.print(); } catch {}
        }, 250);
      });
    } catch {
      try { w.print(); } catch {}
    }
  };

  if (w.document.readyState === 'complete') {
    triggerPrint();
  } else {
    w.addEventListener('load', triggerPrint, { once: true });
  }
  return true;
}

/** Builds a downloadable calendar reminder from a detected task. */
export function downloadIcs(title: string, when: Date) {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Averia AI//Chat//EN', 'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(when)}`, `DTEND:${stamp(new Date(when.getTime() + 30 * 60000))}`,
    `SUMMARY:${title.replace(/\n/g, ' ')}`, 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  download('averia-reminder.ics', new Blob([ics], { type: 'text/calendar' }));
}
