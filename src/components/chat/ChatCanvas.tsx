import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Check, Code2, Copy, Eraser, PenLine, Redo2, Send, Trash2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';

interface CanvasStroke {
  color: string;
  size: number;
  isEraser: boolean;
  points: { x: number; y: number }[];
}

const COLORS = ['#ffffff', '#22d3ee', '#10b981', '#facc15', '#f43f5e', '#a855f7'];
const THICKNESSES: { label: string; size: number; dot: string }[] = [
  { label: 'Thin', size: 2.5, dot: 'h-1.5 w-1.5' },
  { label: 'Medium', size: 5, dot: 'h-2.5 w-2.5' },
  { label: 'Thick', size: 9, dot: 'h-3.5 w-3.5' },
];
const LANGUAGES = ['typescript', 'javascript', 'python', 'html', 'css', 'sql', 'json', 'bash', 'java', 'cpp'];

function drawStroke(ctx: CanvasRenderingContext2D, stroke: CanvasStroke) {
  if (!stroke.points.length) return;
  ctx.save();
  ctx.strokeStyle = stroke.isEraser ? '#0a0a12' : stroke.color;
  ctx.fillStyle = stroke.isEraser ? '#0a0a12' : stroke.color;
  ctx.lineWidth = stroke.isEraser ? stroke.size * 2.8 : stroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.points.length === 1) {
    const p = stroke.points[0];
    ctx.beginPath();
    ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
  if (stroke.points.length === 2) {
    ctx.lineTo(stroke.points[1].x, stroke.points[1].y);
  } else {
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const mx = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
      const my = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
      ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, mx, my);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Shared whiteboard / code canvas with smooth Bezier drawing, thickness, eraser,
 * undo/redo, clear, language selector, and copy button.
 */
export function ChatCanvas({
  open,
  onOpenChange,
  onSendImage,
  onSendCode,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSendImage: (file: File) => Promise<void> | void;
  onSendCode: (code: string) => Promise<void> | void;
}) {
  const [tab, setTab] = useState<'draw' | 'code'>('draw');
  const [color, setColor] = useState('#22d3ee');
  const [brushSize, setBrushSize] = useState(5);
  const [isEraser, setIsEraser] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [code, setCode] = useState('');
  const [language, setLanguage] = useState('typescript');
  const [copied, setCopied] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const activeStrokeRef = useRef<CanvasStroke | null>(null);
  const strokesRef = useRef<CanvasStroke[]>([]);
  const redoStackRef = useRef<CanvasStroke[]>([]);

  const syncHistory = useCallback(() => {
    setCanUndo(strokesRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  const redraw = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0a0a12';
    ctx.fillRect(0, 0, c.width, c.height);
    for (const s of strokesRef.current) drawStroke(ctx, s);
    if (activeStrokeRef.current) drawStroke(ctx, activeStrokeRef.current);
  }, []);

  useEffect(() => {
    if (!open || tab !== 'draw') return;
    redraw();
  }, [open, tab, redraw]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * e.currentTarget.width,
      y: ((e.clientY - r.top) / r.height) * e.currentTarget.height,
    };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    drawingRef.current = true;
    activeStrokeRef.current = {
      color,
      size: brushSize,
      isEraser,
      points: [pos(e)],
    };
    redraw();
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!drawingRef.current || !activeStrokeRef.current) return;
    activeStrokeRef.current.points.push(pos(e));
    redraw();
  };

  const end = () => {
    if (drawingRef.current && activeStrokeRef.current) {
      strokesRef.current.push(activeStrokeRef.current);
      redoStackRef.current = [];
      syncHistory();
    }
    drawingRef.current = false;
    activeStrokeRef.current = null;
  };

  const undo = () => {
    const last = strokesRef.current.pop();
    if (!last) return;
    redoStackRef.current.push(last);
    syncHistory();
    redraw();
  };

  const redo = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    strokesRef.current.push(next);
    syncHistory();
    redraw();
  };

  const clear = () => {
    strokesRef.current = [];
    redoStackRef.current = [];
    activeStrokeRef.current = null;
    syncHistory();
    redraw();
  };

  const shareDraw = async () => {
    const c = canvasRef.current!;
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    await onSendImage(new File([blob], `canvas-${Date.now()}.png`, { type: 'image/png' }));
    clear();
    onOpenChange(false);
  };

  const copyCode = async () => {
    if (!code.trim()) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success('Code copied');
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy');
    }
  };

  const shareCode = async () => {
    if (!code.trim()) return;
    const formatted = `\`\`\`${language}\n${code.trim()}\n\`\`\``;
    await onSendCode(formatted);
    setCode('');
    onOpenChange(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  return createPortal(
    <div
      data-chat-modal="true"
      data-no-global-motion
      style={{ transform: 'none', translate: 'none', transition: 'none' }}
      className="chat-modal-locked fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={() => onOpenChange(false)}
      role="dialog"
      aria-modal="true"
    >
      <div
        data-chat-modal="true"
        data-no-global-motion
        style={{ transform: 'none', translate: 'none', transition: 'none' }}
        onClick={(e) => e.stopPropagation()}
        className="chat-modal-locked relative w-full max-w-2xl max-h-[85vh] overflow-y-auto my-auto rounded-2xl bg-[#10121b]/95 border border-white/10 p-6 shadow-2xl thin-scroll space-y-4"
      >
        <button
          type="button"
          data-no-dark
          data-no-global-motion
          onClick={() => onOpenChange(false)}
          aria-label="Close"
          className="absolute right-4 top-4 h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-white hover:bg-white/10 transition"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="space-y-1 pr-6">
          <h2 className="text-sm font-semibold text-foreground">Canvas</h2>
          <p className="text-xs text-muted-foreground">
            Sketch or share a code snippet straight into the conversation.
          </p>
        </div>

        <div className="flex gap-1.5">
          {(['draw', 'code'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] border transition ${
                tab === t
                  ? 'bg-white text-black border-white font-semibold'
                  : 'border-border/50 text-muted-foreground hover:bg-secondary/40'
              }`}
            >
              {t === 'draw' ? <PenLine className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
              {t === 'draw' ? 'Whiteboard' : 'Code'}
            </button>
          ))}
        </div>

        {tab === 'draw' ? (
          <>
            {/* Compact Toolbar: Colors, Thickness, Eraser, Undo, Redo, Clear */}
            <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-xl border border-white/10 bg-secondary/30">
              {COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    setIsEraser(false);
                    setColor(hex);
                  }}
                  style={{ backgroundColor: hex }}
                  className={`h-5 w-5 rounded-full transition shrink-0 ${
                    !isEraser && color === hex ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                  }`}
                  aria-label={`Color ${hex}`}
                />
              ))}

              <div className="h-4 w-px bg-white/15 mx-0.5" />

              {THICKNESSES.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => setBrushSize(t.size)}
                  title={`${t.label} brush`}
                  className={`h-7 w-7 rounded-full flex items-center justify-center transition ${
                    brushSize === t.size ? 'bg-white/25 ring-1 ring-white' : 'hover:bg-white/10'
                  }`}
                >
                  <span className={`${t.dot} rounded-full bg-white`} />
                </button>
              ))}

              <div className="h-4 w-px bg-white/15 mx-0.5" />

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={`h-7 w-7 rounded-full ${isEraser ? 'bg-amber-400 text-black hover:bg-amber-300' : ''}`}
                onClick={() => setIsEraser((v) => !v)}
                title="Eraser"
              >
                <Eraser className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 rounded-full" disabled={!canUndo} onClick={undo} title="Undo">
                <Undo2 className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 rounded-full" disabled={!canRedo} onClick={redo} title="Redo">
                <Redo2 className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 rounded-full" onClick={clear} title="Clear all">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>

            <canvas
              ref={canvasRef}
              width={880}
              height={440}
              style={{ touchAction: 'none' }}
              onTouchStart={(e) => e.preventDefault()}
              onTouchMove={(e) => e.preventDefault()}
              onPointerDown={start}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onPointerLeave={end}
              className="w-full rounded-xl border border-cyan-300/25 touch-none bg-[#0a0a12] cursor-crosshair"
            />
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={clear} className="gap-1.5">
                <Trash2 className="h-3.5 w-3.5" /> Clear
              </Button>
              <Button size="sm" onClick={() => void shareDraw()} className="gap-1.5 flex-1">
                <Send className="h-3.5 w-3.5" /> Share board
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Code language"
                className="h-8 rounded-lg border border-border/60 bg-secondary/50 px-2.5 text-xs font-mono text-foreground focus:outline-none"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => void copyCode()} disabled={!code.trim()}>
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <Textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              rows={13}
              placeholder={`// write ${language} snippet here…`}
              className="font-mono text-xs leading-relaxed bg-[#0a0a12] border-white/10 thin-scroll"
            />
            <Button size="sm" onClick={() => void shareCode()} disabled={!code.trim()} className="gap-1.5">
              <Send className="h-3.5 w-3.5" /> Share code
            </Button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
