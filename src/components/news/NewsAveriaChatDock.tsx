import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus, ArrowUp, X, Newspaper, FileText, Image as ImageIcon,
  Video, Music, File as FileIcon, Loader2, ArrowUpRight, ChevronDown, Check,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useIsMobile } from '@/hooks/use-mobile';
import { useScope } from '@/lib/scope';
import { getAllAvailableGeminiKeys, streamConversationalDirect } from '@/lib/genesisDirectEngine';
import { toast } from 'sonner';
import type { MediaNewsArticle } from '@/types/news-media';

type DockModel = 'intelligence' | 'ignite' | 'synthesis';

interface DockAttachment {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'audio' | 'text' | 'file';
  dataUrl?: string;
  textContent?: string;
  preview?: string;
}

interface DockMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachedNews?: MediaNewsArticle | null;
  attachments?: DockAttachment[];
}

interface NewsAveriaChatDockProps {
  activeArticleContext?: MediaNewsArticle | null;
}

const SUPABASE_BASE_URL = (import.meta.env.VITE_SUPABASE_URL || 'https://qhmxmwigvexyxvklukns.supabase.co').replace(/\/+$/, '');
const AVERIA_CHAT_URL = `${SUPABASE_BASE_URL}/functions/v1/averia-ai`;

const MOBILE_ROTATING_PLACEHOLDERS = ['Ask Averia', 'Drop news', 'Attach file'] as const;

const MODEL_OPTIONS: Array<{ id: DockModel; label: string; dot: string; desc: string }> = [
  { id: 'intelligence', label: 'Intelligence', dot: 'bg-cyan-400', desc: '10-rule & multi-agent forensic verification' },
  { id: 'ignite', label: 'Ignite', dot: 'bg-yellow-400', desc: 'Fast conversational Q&A' },
  { id: 'synthesis', label: 'Synthesis', dot: 'bg-purple-400', desc: 'Creative & visual analysis' },
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

function formatNewsContextBlock(article: MediaNewsArticle): string {
  const subagentNotes = article.verificationMetadata?.subagentNotes || [];
  const rulesSummary = subagentNotes.length > 0
    ? `10-Rule Subagent Checks:\n${subagentNotes.map((r) => `- ${r.ruleName}: ${r.passed ? 'PASS' : 'FLAG'} (${r.score}%) — ${r.summary}`).join('\n')}`
    : '';
  const lines = [
    `Title: ${article.title}`,
    `Source: ${article.source?.name || 'Unknown'}`,
    `Published: ${article.publishedAt || 'Unknown'}`,
    `Category: ${article.newsCategory || article.category || 'general'} (${article.mediaType})`,
    article.url && article.url !== '#' ? `URL: ${article.url}` : '',
    typeof article.confidenceScore === 'number' ? `Pipeline Confidence Score: ${article.confidenceScore}%` : '',
    article.evidenceSummary ? `10-Rule Pipeline Evidence: ${article.evidenceSummary}` : '',
    rulesSummary,
    article.description ? `Summary: ${article.description}` : '',
    article.content && article.content !== article.description ? `Content: ${article.content.slice(0, 1200)}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export function NewsAveriaChatDock({ activeArticleContext: _unusedActiveContext }: NewsAveriaChatDockProps) {
  const { user } = useAuth();
  const scope = useScope();
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] = useState<DockModel>('intelligence');
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [droppedNews, setDroppedNews] = useState<MediaNewsArticle | null>(null);
  const [attachments, setAttachments] = useState<DockAttachment[]>([]);
  const [isDraggingCardOrFile, setIsDraggingCardOrFile] = useState(false);
  const [globalCardDragging, setGlobalCardDragging] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [messages, setMessages] = useState<DockMessage[]>([]);
  const [convId, setConvId] = useState<string | null>(null);
  const [mediaViewerOpen, setMediaViewerOpen] = useState(false);
  const [dockVisible, setDockVisible] = useState(true);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [areaBounds, setAreaBounds] = useState<{ left: number; right: number }>({ left: 0, right: 0 });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const composerBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMobile) return;
    const id = window.setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % MOBILE_ROTATING_PLACEHOLDERS.length);
    }, 7000);
    return () => window.clearInterval(id);
  }, [isMobile]);

  useEffect(() => {
    const updateBounds = () => {
      if (typeof window === 'undefined' || window.innerWidth < 768) {
        setAreaBounds({ left: 0, right: 0 });
        return;
      }
      if (mediaViewerOpen) {
        const rightRail = window.innerWidth >= 1280 ? 360 : window.innerWidth >= 1024 ? 330 : 0;
        setAreaBounds({ left: 0, right: rightRail });
        return;
      }
      const sidebarEl = document.querySelector<HTMLElement>('[data-app-sidebar]');
      const leftOffset = sidebarEl ? Math.max(0, Math.round(sidebarEl.getBoundingClientRect().right)) : 0;
      setAreaBounds({ left: leftOffset, right: 0 });
    };

    updateBounds();
    const sidebarEl = document.querySelector<HTMLElement>('[data-app-sidebar]');
    const ro = typeof ResizeObserver !== 'undefined' && sidebarEl ? new ResizeObserver(updateBounds) : null;
    if (ro && sidebarEl) ro.observe(sidebarEl);
    sidebarEl?.addEventListener('transitionend', updateBounds);
    window.addEventListener('resize', updateBounds);
    return () => {
      ro?.disconnect();
      sidebarEl?.removeEventListener('transitionend', updateBounds);
      window.removeEventListener('resize', updateBounds);
    };
  }, [mediaViewerOpen]);

  useEffect(() => {
    const publishHeight = () => {
      const el = composerBoxRef.current;
      if (!dockVisible || !el) {
        window.dispatchEvent(new CustomEvent('averia:chat-dock-height', { detail: { bottomOffset: 0 } }));
        return;
      }
      const rect = el.getBoundingClientRect();
      const bottomOffset = Math.max(0, Math.round(window.innerHeight - rect.top));
      window.dispatchEvent(new CustomEvent('averia:chat-dock-height', { detail: { bottomOffset } }));
    };

    publishHeight();
    const el = composerBoxRef.current;
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(publishHeight) : null;
    if (ro && el) ro.observe(el);
    window.addEventListener('resize', publishHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', publishHeight);
    };
  }, [dockVisible, input, attachments.length, isDraggingCardOrFile, globalCardDragging, droppedNews?.id, areaBounds.left, areaBounds.right]);

  useEffect(() => {
    const onViewerState = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const isOpen = Boolean(detail?.open);
      setMediaViewerOpen(isOpen);
      if (isOpen && detail?.isReel) {
        setDockVisible(Boolean(detail?.chatDockOpen));
      } else {
        setDockVisible(true);
      }
    };
    window.addEventListener('averia:media-viewer-state', onViewerState);
    return () => window.removeEventListener('averia:media-viewer-state', onViewerState);
  }, []);

  // Highlight drop zone smoothly whenever a user starts dragging any News card anywhere on /news
  useEffect(() => {
    const onDragState = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setGlobalCardDragging(Boolean(detail?.dragging));
    };
    window.addEventListener('averia:news-drag-state', onDragState);
    return () => window.removeEventListener('averia:news-drag-state', onDragState);
  }, []);

  useEffect(() => {
    if (popupOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, popupOpen]);

  // Only attach news when the user explicitly drags & drops a news card into the chatbox
  const effectiveContextNews: MediaNewsArticle | null = droppedNews;

  const addLocalFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files);
    const added: DockAttachment[] = [];

    for (const file of list) {
      if (file.size > 15 * 1024 * 1024) {
        toast.error(`${file.name} is larger than 15MB`);
        continue;
      }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (file.type.startsWith('image/')) {
        const dataUrl = await readFileAsDataUrl(file);
        added.push({ id, name: file.name, kind: 'image', dataUrl, preview: dataUrl });
      } else if (file.type.startsWith('video/')) {
        const dataUrl = await readFileAsDataUrl(file);
        added.push({ id, name: file.name, kind: 'video', dataUrl });
      } else if (file.type.startsWith('audio/')) {
        const dataUrl = await readFileAsDataUrl(file);
        added.push({ id, name: file.name, kind: 'audio', dataUrl });
      } else if (file.type.startsWith('text/') || /\.(txt|md|json|csv)$/i.test(file.name)) {
        const textContent = (await readFileAsText(file)).slice(0, 6000);
        added.push({ id, name: file.name, kind: 'text', textContent });
      } else {
        added.push({ id, name: file.name, kind: 'file', textContent: `Uploaded file: ${file.name} (${file.type || 'binary'}, ${Math.round(file.size / 1024)} KB)` });
      }
    }

    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added]);
    }
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingCardOrFile(false);
      setGlobalCardDragging(false);

      const newsJson = e.dataTransfer.getData('application/x-averia-news');
      if (newsJson) {
        try {
          const parsed = JSON.parse(newsJson) as MediaNewsArticle;
          if (parsed && parsed.title) {
            setDroppedNews(parsed);
            textareaRef.current?.focus();
            toast.success(`Attached "${parsed.title.slice(0, 48)}..."`);
            return;
          }
        } catch {
          // ignore malformed drag payload
        }
      }

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        await addLocalFiles(e.dataTransfer.files);
        textareaRef.current?.focus();
      }
    },
    [addLocalFiles],
  );

  const handlePaste = useCallback(
    async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        e.preventDefault();
        await addLocalFiles(files);
      }
    },
    [addLocalFiles],
  );

  const ensureUnifiedConversation = useCallback(async (firstPrompt: string): Promise<string | null> => {
    if (!user?.id) return null;
    if (convId) return convId;
    try {
      const title = firstPrompt.slice(0, 60) + (firstPrompt.length > 60 ? '...' : '') || 'News Analysis';
      if (scope.isJoint && scope.workspaceId) {
        const { data } = await supabase
          .from('shared_ai_conversations')
          .insert({ workspace_id: scope.workspaceId, title })
          .select('id')
          .single();
        if (data?.id) {
          setConvId(data.id);
          window.dispatchEvent(new CustomEvent('averia:conv-changed'));
          window.dispatchEvent(new CustomEvent('averia:active-conv', { detail: { id: data.id } }));
          return data.id;
        }
      } else {
        const { data } = await supabase
          .from('ai_conversations')
          .insert({ user_id: user.id, title })
          .select('id')
          .single();
        if (data?.id) {
          setConvId(data.id);
          window.dispatchEvent(new CustomEvent('averia:conv-changed'));
          window.dispatchEvent(new CustomEvent('averia:active-conv', { detail: { id: data.id } }));
          return data.id;
        }
      }
    } catch {
      // continue without DB thread if guest/offline
    }
    return null;
  }, [user?.id, convId, scope.isJoint, scope.workspaceId]);

  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if ((!trimmed && !effectiveContextNews && attachments.length === 0) || isStreaming) return;

    const displayPrompt =
      trimmed ||
      (effectiveContextNews
        ? `Analyze & run Averia 10-rule intelligence verification on: "${effectiveContextNews.title}"`
        : 'Perform deep forensic analysis on the attached media.');

    const attachedNewsSnapshot = effectiveContextNews;
    const attachedFilesSnapshot = [...attachments];

    const userMsg: DockMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: displayPrompt,
      attachedNews: attachedNewsSnapshot,
      attachments: attachedFilesSnapshot,
    };

    const assistantId = `a-${Date.now()}`;
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '' }]);
    setInput('');
    setDroppedNews(null);
    setAttachments([]);
    setPopupOpen(true);
    setIsStreaming(true);

    const activeConvId = await ensureUnifiedConversation(displayPrompt);
    const newsBlock = attachedNewsSnapshot ? `\n\n[ACTIVE NEWS CONTEXT]\n${formatNewsContextBlock(attachedNewsSnapshot)}` : '';
    const attachmentSummary = attachedFilesSnapshot.length
      ? `\n\n[Attachments: ${attachedFilesSnapshot.map((a) => `${a.name} (${a.kind})`).join(', ')}]`
      : '';
    const fullUserText = `${displayPrompt}${newsBlock}`;

    if (activeConvId && user?.id) {
      if (scope.isJoint && scope.workspaceId) {
        await supabase.from('shared_ai_messages').insert({
          workspace_id: scope.workspaceId,
          conversation_id: activeConvId,
          author_id: user.id,
          role: 'user',
          content: fullUserText + attachmentSummary,
        });
      } else {
        await supabase.from('ai_messages').insert({
          conversation_id: activeConvId,
          role: 'user',
          content: fullUserText + attachmentSummary,
        });
      }
    }

    // Build payload matching AveriaAI (/averia-ai) format cleanly
    const priorHistory = messages.map((m) => ({
      role: m.role,
      content: m.attachedNews
        ? `${m.content}\n\n[News Context: ${m.attachedNews.title}]`
        : m.content,
    }));

    let latestContent: any = fullUserText;
    if (attachedFilesSnapshot.length > 0) {
      const parts: any[] = [{ type: 'text', text: fullUserText }];
      for (const a of attachedFilesSnapshot) {
        if ((a.kind === 'image' || a.kind === 'video' || a.kind === 'audio') && a.dataUrl) {
          parts.push({ type: 'image_url', image_url: { url: a.dataUrl } });
        } else if (a.textContent) {
          parts.push({ type: 'text', text: `\n--- File: ${a.name} ---\n${a.textContent}` });
        }
      }
      latestContent = parts;
    }

    const payloadMessages = [...priorHistory, { role: 'user', content: latestContent }];
    const forensicMode = Boolean(
      attachedFilesSnapshot.length > 0 ||
      attachedNewsSnapshot ||
      /\b(verify|fact[-\s]?check|fake|real|debunk|deepfake|ai[-\s]?generated|forensic|10-rule)\b/i.test(displayPrompt),
    );

    // Reuse existing 10-rule / 10-subagent pipeline for unindexed claims/URLs before streaming
    if (forensicMode && !attachedNewsSnapshot?.verificationMetadata?.subagentNotes?.length && attachedFilesSnapshot.length === 0) {
      try {
        const qSnippet = (attachedNewsSnapshot?.url && attachedNewsSnapshot.url !== '#'
          ? attachedNewsSnapshot.title
          : displayPrompt
        ).slice(0, 120);
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 4500);
        const syncRes = await fetch('/api/news/search-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: qSnippet, maxItems: 5 }),
          signal: controller.signal,
        }).finally(() => window.clearTimeout(timer));

        if (syncRes.ok) {
          const syncJson = await syncRes.json().catch(() => null);
          const matched = Array.isArray(syncJson?.items) ? syncJson.items.slice(0, 3) : [];
          if (matched.length > 0) {
            const notes = matched
              .map((it: any) => `- [${String(it.category || 'verified').toUpperCase()} · ${it.confidence_score ?? 80}%] ${it.title} (${it.source_name || 'Source'}): ${it.evidence_summary || ''}`)
              .join('\n');
            latestContent = `${fullUserText}\n\n[GENESIS 10-RULE / 10-SUBAGENT CORROBORATION]\n${notes}`;
            payloadMessages[payloadMessages.length - 1] = { role: 'user', content: latestContent };
          }
        }
      } catch {
        // non-blocking: proceed directly to Intelligence stream
      }
    }

    let finalReply = '';

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const authToken = sessionData?.session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

      const resp = await fetch(AVERIA_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          'x-client-info': 'averia-ai-client',
        },
        body: JSON.stringify({
          messages: payloadMessages,
          conversationId: activeConvId,
          forensicMode,
          model: selectedModel,
        }),
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`Status ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          let line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(jsonStr);
            const delta = parsed?.choices?.[0]?.delta?.content;
            if (delta) {
              finalReply += delta;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: finalReply } : m)),
              );
            }
          } catch {
            // partial frame
          }
        }
      }
    } catch {
      // Fallback to direct key rotation using the exact same Averia client engine
      try {
        const availableKeys = await getAllAvailableGeminiKeys(supabase);
        if (availableKeys.length > 0) {
          await streamConversationalDirect({
            userPrompt: fullUserText,
            conversationHistory: priorHistory.map((h) => ({
              role: h.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: h.content }],
            })),
            availableKeys,
            systemInstruction:
              'You are Averia Intelligence inside the News workspace. Provide clear, grounded fact-checking and analysis based on verified evidence.',
            onChunk: (delta) => {
              finalReply += delta;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: finalReply } : m)),
              );
            },
          });
        }
      } catch {
        // handled below
      }
    }

    if (!finalReply) {
      finalReply =
        attachedNewsSnapshot?.evidenceSummary
          ? `**Pipeline Verdict (${attachedNewsSnapshot.confidenceScore ?? 85}% confidence):**\n${attachedNewsSnapshot.evidenceSummary}`
          : 'Averia AI could not reach the model endpoint right now. Please sign in or retry in a moment.';
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content: finalReply } : m)),
      );
    }

    if (activeConvId && user?.id && finalReply) {
      if (scope.isJoint && scope.workspaceId) {
        await supabase
          .from('shared_ai_messages')
          .insert({ workspace_id: scope.workspaceId, conversation_id: activeConvId, author_id: null, role: 'assistant', content: finalReply });
        await supabase
          .from('shared_ai_conversations')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', activeConvId);
      } else {
        await supabase
          .from('ai_messages')
          .insert({ conversation_id: activeConvId, role: 'assistant', content: finalReply });
        await supabase
          .from('ai_conversations')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', activeConvId);
      }
      window.dispatchEvent(new CustomEvent('averia:conv-changed'));
    }

    setIsStreaming(false);
  }, [input, effectiveContextNews, attachments, isStreaming, ensureUnifiedConversation, user?.id, scope.isJoint, scope.workspaceId, messages, selectedModel]);

  const activeModelMeta = MODEL_OPTIONS.find((m) => m.id === selectedModel) || MODEL_OPTIONS[0];
  const hasPayload = Boolean(input.trim() || effectiveContextNews || attachments.length > 0);

  if (!dockVisible) return null;

  const activePlaceholder = isMobile
    ? MOBILE_ROTATING_PLACEHOLDERS[placeholderIdx]
    : 'Ask Averia AI, drop news, or attach...';

  return (
    <div
      style={{ left: `${areaBounds.left}px`, right: `${areaBounds.right}px` }}
      className={`fixed bottom-[max(1.25rem,calc(env(safe-area-inset-bottom)+1rem))] sm:bottom-6 ${
        popupOpen ? 'z-[145]' : 'z-[135]'
      } flex flex-col items-center pointer-events-none transition-[left,right] duration-200`}
    >
      <div className="w-[calc(100%-2.75rem)] sm:w-[calc(100%-2rem)] max-w-2xl mx-auto">
      {/* Mid-Screen Centered Response Popup (Closed by default) */}
      <AnimatePresence>
        {popupOpen && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="pointer-events-auto mb-2.5 rounded-3xl border border-white/[0.12] bg-[#111118]/95 backdrop-blur-2xl shadow-2xl overflow-hidden flex flex-col max-h-[45dvh]"
          >
            <div className="h-11 px-4 flex items-center justify-between gap-2 border-b border-white/[0.07] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`h-2.5 w-2.5 rounded-full ${activeModelMeta.dot} shrink-0`} />
                <span className="text-xs font-semibold truncate">Averia {activeModelMeta.label}</span>
                {isStreaming && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-compact-pill
                  onClick={() => {
                    setPopupOpen(false);
                    navigate(
                      convId
                        ? `/averia-ai?conv=${encodeURIComponent(convId)}`
                        : `/averia-ai?q=${encodeURIComponent(messages[messages.length - 2]?.content || '')}`,
                    );
                  }}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-medium text-foreground transition"
                >
                  Open full <ArrowUpRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-compact-pill
                  onClick={() => setPopupOpen(false)}
                  className="h-7 w-7 rounded-full bg-white/[0.07] hover:bg-white/[0.15] flex items-center justify-center text-muted-foreground hover:text-foreground transition"
                  aria-label="Close response popup"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 thin-scroll">
              {messages.map((m) => (
                <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                  {m.attachedNews && (
                    <div className="mb-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.07] text-[11px] text-muted-foreground max-w-full">
                      <Newspaper className="h-3 w-3 shrink-0" />
                      <span className="truncate">{m.attachedNews.title}</span>
                    </div>
                  )}
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words max-w-[92%] ${
                      m.role === 'user'
                        ? 'bg-white text-black font-medium rounded-br-sm'
                        : 'bg-white/[0.05] text-foreground/95 rounded-bl-sm'
                    }`}
                  >
                    {m.content || (isStreaming && m.role === 'assistant' ? 'Analyzing with Averia Intelligence...' : '')}
                  </div>
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Gemini-Style Bottom-Center Floating Composer */}
      <div
        ref={composerBoxRef}
        data-news-chat-composer
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isDraggingCardOrFile) setIsDraggingCardOrFile(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDraggingCardOrFile(false);
        }}
        onDrop={handleDrop}
        className={`pointer-events-auto rounded-[28px] border backdrop-blur-2xl shadow-2xl transition-all ${
          isDraggingCardOrFile || globalCardDragging
            ? 'bg-[#171828]/98 border-white/60 ring-2 ring-white/30'
            : 'bg-[#13131b]/95 border-white/[0.12]'
        }`}
      >
        {(isDraggingCardOrFile || globalCardDragging) && (
          <div className="px-4 pt-2.5 pb-0.5 text-center text-[11px] font-medium text-white/90">
            Drop news card or file here to verify &amp; analyze with Averia AI
          </div>
        )}

        {/* Context & Attachment Chips */}
        {(effectiveContextNews || attachments.length > 0) && (
          <div className="px-3 pt-1.5 sm:px-3.5 sm:pt-2 flex flex-wrap gap-1.5">
            {effectiveContextNews && (
              <div className="inline-flex items-center gap-1.5 max-w-[260px] rounded-full bg-white/[0.08] border border-white/[0.1] pl-2.5 pr-1.5 py-0.5 text-[10.5px] text-foreground">
                <Newspaper className="h-3 w-3 shrink-0 text-cyan-400" />
                <span className="truncate font-medium">
                  {effectiveContextNews.title}
                </span>
                <button
                  type="button"
                  data-compact-pill
                  onClick={() => setDroppedNews(null)}
                  className="h-4 w-4 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0"
                  aria-label="Remove attached news"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            )}

            {attachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-1.5 max-w-[200px] rounded-full bg-white/[0.08] border border-white/[0.1] pl-2 pr-1.5 py-1 text-[11px] text-foreground"
              >
                {att.kind === 'image' && att.preview ? (
                  <img src={att.preview} alt={att.name} className="h-4 w-4 rounded-full object-cover shrink-0" />
                ) : att.kind === 'video' ? (
                  <Video className="h-3 w-3 shrink-0 text-purple-400" />
                ) : att.kind === 'audio' ? (
                  <Music className="h-3 w-3 shrink-0 text-emerald-400" />
                ) : att.kind === 'text' ? (
                  <FileText className="h-3 w-3 shrink-0 text-sky-400" />
                ) : (
                  <FileIcon className="h-3 w-3 shrink-0 text-zinc-300" />
                )}
                <span className="truncate">{att.name}</span>
                <button
                  type="button"
                  data-compact-pill
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                  className="h-4 w-4 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0"
                  aria-label="Remove attachment"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Composer Input Row — Elevated, slim horizontal mobile inset & taller Gemini-style proportions */}
        <div className="flex items-end gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2.5 sm:py-3 min-h-[60px] sm:min-h-[68px]">
          <button
            type="button"
            data-compact-pill
            onClick={() => fileInputRef.current?.click()}
            className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/[0.07] hover:bg-white/[0.14] active:scale-95 flex items-center justify-center text-foreground shrink-0 transition"
            title="Attach image, video, audio, or document"
            aria-label="Attach files"
          >
            <Plus className="h-[18px] w-[18px]" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*,text/*,.pdf,.json,.csv,.md"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) addLocalFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            rows={1}
            placeholder={activePlaceholder}
            className="flex-1 min-w-0 bg-transparent border-0 outline-none resize-none py-2 px-1.5 text-[14.5px] sm:text-[15px] leading-relaxed min-h-[42px] sm:min-h-[44px] max-h-32 overflow-y-auto thin-scroll placeholder:text-muted-foreground"
          />

          {/* Intelligence Model Selector Pill */}
          <div className="relative shrink-0">
            <button
              type="button"
              data-compact-pill
              onClick={() => setShowModelMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-foreground transition"
              aria-label="Select Averia model"
            >
              <span className={`h-2 w-2 rounded-full ${activeModelMeta.dot}`} />
              <span className="hidden sm:inline">{activeModelMeta.label}</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            <AnimatePresence>
              {showModelMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowModelMenu(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                    className="absolute bottom-12 right-0 z-50 w-64 rounded-2xl border border-white/[0.12] bg-[#16161f] p-1.5 shadow-2xl"
                  >
                    {MODEL_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-compact-pill
                        onClick={() => {
                          setSelectedModel(opt.id);
                          setShowModelMenu(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition ${
                          selectedModel === opt.id ? 'bg-white/[0.12] text-white' : 'hover:bg-white/[0.06] text-foreground/85'
                        }`}
                      >
                        <span className={`h-2 w-2 rounded-full shrink-0 ${opt.dot}`} />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold">{opt.label}</div>
                          <div className="text-[10.5px] text-muted-foreground truncate">{opt.desc}</div>
                        </div>
                        {selectedModel === opt.id && <Check className="h-3.5 w-3.5 text-white shrink-0" />}
                      </button>
                    ))}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

          {messages.length > 0 && !popupOpen && (
            <button
              type="button"
              data-compact-pill
              onClick={() => setPopupOpen(true)}
              className="h-9 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-foreground shrink-0 transition"
              title="Show last response"
            >
              Reply
            </button>
          )}

          <button
            type="button"
            data-compact-pill
            data-active={hasPayload && !isStreaming ? 'true' : undefined}
            disabled={!hasPayload || isStreaming}
            onClick={handleSend}
            className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 transition active:scale-95 ${
              hasPayload && !isStreaming
                ? '!bg-white !text-black shadow-sm hover:opacity-95'
                : 'bg-white/[0.06] text-muted-foreground opacity-60'
            }`}
            aria-label="Send to Averia AI"
          >
            {isStreaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-[18px] w-[18px] stroke-[2.25]" />}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
