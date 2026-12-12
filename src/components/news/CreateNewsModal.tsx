import { useRef, useState } from 'react';
import {
  Film, Image as ImageIcon, FileText, Smartphone, Upload,
  CheckCircle2, Loader2, ShieldCheck, Cpu, X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { mapNewsItemRow } from '@/lib/newsFeedClient';
import { toast } from 'sonner';
import type { MediaNewsArticle } from '@/types/news-media';

const USER_NEWS_STORAGE_BUCKET = 'user_data';
const MAX_SERVER_FALLBACK_BYTES = 3 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

type UploadKind = 'long_video' | 'short_video' | 'image' | 'text';

const KINDS: Array<{ id: UploadKind; label: string; icon: typeof Film; accept?: string }> = [
  { id: 'long_video', label: 'Long Video', icon: Film, accept: 'video/*' },
  { id: 'short_video', label: 'Reel', icon: Smartphone, accept: 'video/*' },
  { id: 'image', label: 'Image', icon: ImageIcon, accept: 'image/*' },
  { id: 'text', label: 'Text', icon: FileText },
];

interface CreateNewsModalProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated?: (article: MediaNewsArticle) => void;
}

export function CreateNewsModal({ open, onOpenChange, onCreated }: CreateNewsModalProps) {
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  const [kind, setKind] = useState<UploadKind>('long_video');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [aiGenerated, setAiGenerated] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const [stage, setStage] = useState<'idle' | 'uploading' | 'verified'>('idle');
  const [creating, setCreating] = useState(false);
  const [verifiedRow, setVerifiedRow] = useState<any | null>(null);

  const activeKindMeta = KINDS.find((k) => k.id === kind) || KINDS[0];

  const reset = () => {
    setKind('long_video');
    setTitle('');
    setBody('');
    setSourceUrl('');
    setAiGenerated(false);
    setFile(null);
    setStage('idle');
    setCreating(false);
    setVerifiedRow(null);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) reset();
    onOpenChange(nextOpen);
  };

  const handleUploadAndVerify = async () => {
    if (!user) {
      toast.error('Please sign in to upload news');
      return;
    }
    if (!title.trim()) {
      toast.error('Add a headline first');
      return;
    }
    if (kind === 'text' && !body.trim()) {
      toast.error('Write the news body or summary');
      return;
    }
    if (kind !== 'text' && !file && !sourceUrl.trim()) {
      toast.error(`Select a ${activeKindMeta.label.toLowerCase()} file from your device or provide a URL`);
      return;
    }

    setStage('uploading');
    try {
      let uploadedMediaUrl: string | null = null;
      let fallbackFileData: { base64: string; fileName: string; contentType: string } | null = null;

      if (file) {
        const maxBytes = kind === 'image' ? 25 * 1024 * 1024 : 250 * 1024 * 1024;
        if (file.size > maxBytes) {
          toast.error(`File is too large (max ${kind === 'image' ? '25MB' : '250MB'})`);
          setStage('idle');
          return;
        }
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `${user.id}/user_news/${Date.now()}-${safeName}`;
        const { error: upErr } = await supabase.storage
          .from(USER_NEWS_STORAGE_BUCKET)
          .upload(path, file, {
            upsert: false,
            contentType: file.type || undefined,
            cacheControl: '3600',
          });

        if (upErr) {
          if (file.size <= MAX_SERVER_FALLBACK_BYTES) {
            const base64 = await fileToBase64(file);
            fallbackFileData = {
              base64,
              fileName: safeName,
              contentType: file.type || 'application/octet-stream',
            };
          } else {
            toast.error(`Storage upload failed (bucket "${USER_NEWS_STORAGE_BUCKET}"): ${upErr.message}`);
            setStage('idle');
            return;
          }
        } else {
          const { data: publicData } = supabase.storage
            .from(USER_NEWS_STORAGE_BUCKET)
            .getPublicUrl(path);
          uploadedMediaUrl = publicData?.publicUrl || null;

          if (!uploadedMediaUrl) {
            const { data: signed, error: signErr } = await supabase.storage
              .from(USER_NEWS_STORAGE_BUCKET)
              .createSignedUrl(path, 60 * 60 * 24 * 365);
            if (signErr) {
              toast.error(`Could not resolve media URL in "${USER_NEWS_STORAGE_BUCKET}": ${signErr.message}`);
              setStage('idle');
              return;
            }
            uploadedMediaUrl = signed?.signedUrl || null;
          }

          if (!uploadedMediaUrl) {
            toast.error(`Could not resolve uploaded file URL from "${USER_NEWS_STORAGE_BUCKET}" bucket.`);
            setStage('idle');
            return;
          }
        }
      }

      const { data: { session } } = await supabase.auth.getSession();
      const accessToken = session?.access_token;
      const authorName =
        (user.user_metadata as any)?.full_name ||
        (user.user_metadata as any)?.name ||
        user.email?.split('@')[0] ||
        'Averia Creator';

      const resp = await fetch('/api/news/verify-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          userId: user.id,
          mediaType: kind,
          title: title.trim(),
          bodyText: body.trim(),
          mediaUrl: uploadedMediaUrl || sourceUrl.trim() || null,
          sourceUrl: sourceUrl.trim() || null,
          sourceName: authorName,
          aiHint: aiGenerated,
          fileData: fallbackFileData,
        }),
      });

      const payload = await resp.json().catch(() => null);
      if (!resp.ok || !payload?.ok || !payload?.row) {
        throw new Error(payload?.error || '10-rule backend verification failed');
      }

      setVerifiedRow(payload.row);
      setStage('verified');
      toast.success('Verified by 10-rule pipeline! Click Create to publish to feed.');
    } catch (err: any) {
      toast.error(err?.message || 'Upload verification failed');
      setStage('idle');
    }
  };

  const handleCreate = async () => {
    if (!verifiedRow) return;
    setCreating(true);
    try {
      // Load confirmed record from Supabase `user_data` within <1s for immediate feed injection
      let dbRow = verifiedRow;
      if (verifiedRow.id && !String(verifiedRow.id).startsWith('local-')) {
        const { data } = await (supabase as any)
          .from('user_data')
          .select('*')
          .eq('id', verifiedRow.id)
          .maybeSingle();
        if (data) dbRow = data;
      }

      const article = mapNewsItemRow({
        ...dbRow,
        source_url: dbRow.source_url || dbRow.media_url || `#user-data-${dbRow.id}`,
        description: dbRow.summary,
        content: dbRow.summary,
        source_name: dbRow.source_name || 'Averia Creator',
        published_at: dbRow.created_at,
        _isUserContent: true,
      });

      window.dispatchEvent(new CustomEvent('averia:user-content-created', { detail: { article, row: dbRow } }));
      onCreated?.(article);
      toast.success(`Published to ${article.newsCategory === 'ai' ? 'AI Assist' : 'Trusted'} feed!`);
      handleClose(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create News</DialogTitle>
          <DialogDescription>
            Upload media or text, run the 10-rule backend verification, then click Create to publish directly to your feed.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => {
            const active = kind === k.id;
            return (
              <button
                key={k.id}
                type="button"
                data-compact-pill
                data-active={active ? 'true' : undefined}
                disabled={stage !== 'idle'}
                onClick={() => { setKind(k.id); setFile(null); }}
                className={`inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-[13px] transition ${
                  active ? '!bg-white !text-black font-semibold shadow-sm' : 'bg-white/[0.06] text-muted-foreground hover:text-foreground'
                }`}
              >
                <k.icon className="h-3.5 w-3.5" />
                {k.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-3 pt-1">
          <Input
            placeholder="Headline / Title"
            value={title}
            disabled={stage !== 'idle'}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={180}
          />

          {kind !== 'text' && (
            <div className="space-y-2">
              <input
                ref={fileRef}
                type="file"
                accept={activeKindMeta.accept}
                hidden
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={stage !== 'idle'}
                  onClick={() => fileRef.current?.click()}
                  className="flex-1 justify-start gap-2 rounded-xl bg-white/[0.04]"
                >
                  <Upload className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    {file ? `${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)` : `Choose ${activeKindMeta.label} file from device`}
                  </span>
                </Button>
                {file && stage === 'idle' && (
                  <Button type="button" variant="ghost" size="icon" onClick={() => setFile(null)} aria-label="Remove file">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          )}

          <Textarea
            placeholder={kind === 'text' ? 'Write the full news report or factual summary…' : 'Describe the key points, claims, and context…'}
            value={body}
            disabled={stage !== 'idle'}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
          />

          <Input
            placeholder="Source / Reference URL (optional)"
            value={sourceUrl}
            disabled={stage !== 'idle'}
            onChange={(e) => setSourceUrl(e.target.value)}
          />

          <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-sky-400" />
              <Label htmlFor="ai-hint-switch" className="text-xs font-medium cursor-pointer">
                AI-generated media or AI technology topic
              </Label>
            </div>
            <Switch
              id="ai-hint-switch"
              checked={aiGenerated}
              disabled={stage !== 'idle'}
              onCheckedChange={setAiGenerated}
            />
          </div>
        </div>

        {stage === 'verified' && verifiedRow && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-300">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" />
                10-Rule Verification Passed · {verifiedRow.category === 'ai' ? 'AI Assist' : 'Trusted'}
              </span>
              <span>{verifiedRow.confidence_score}% confidence</span>
            </div>
            <p className="text-xs text-foreground/85 line-clamp-3">{verifiedRow.summary}</p>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => handleClose(false)}>Cancel</Button>

          {stage !== 'verified' ? (
            <button
              type="button"
              data-compact-pill
              data-active="true"
              disabled={stage === 'uploading'}
              onClick={handleUploadAndVerify}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-full text-sm !bg-white !text-black font-semibold shadow-sm hover:opacity-95 active:scale-95 transition disabled:opacity-60"
            >
              {stage === 'uploading' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Verifying (10 rules)...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Upload
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              data-compact-pill
              data-active="true"
              disabled={creating}
              onClick={handleCreate}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-full text-sm !bg-white !text-black font-semibold shadow-sm hover:opacity-95 active:scale-95 transition disabled:opacity-60"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Create
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
