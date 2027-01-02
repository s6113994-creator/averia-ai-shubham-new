import { useCallback, useEffect, useRef, useState } from 'react';
import { Code2, Copy, Eraser, PenTool, Redo2, Share2, Trash2, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

export interface StrokeSegment {
  strokeId?: string;
  isStart?: boolean;
  isEnd?: boolean;
  isEraser?: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  size: number;
}

interface StrokeRecord {
  id: string;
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

interface Props {
  open: boolean;
  embedded?: boolean;
  overVideo?: boolean;
  initialTab?: 'whiteboard' | 'code';
  onTabChange?: (tab: 'whiteboard' | 'code') => void;
  onClose: () => void;
  onStroke: (segment: StrokeSegment) => void;
  onClear: () => void;
  onShareBoard?: () => void;
  remoteStroke: StrokeSegment | null;
  remoteClearTick: number;
  codeContent?: string;
  onCodeChange?: (next: string) => void;
}

function renderStrokePath(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stroke: StrokeRecord,
) {
  if (stroke.points.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = stroke.isEraser ? 'destination-out' : 'source-over';
  ctx.strokeStyle = stroke.isEraser ? '#000000' : stroke.color;
  ctx.fillStyle = stroke.isEraser ? '#000000' : stroke.color;
  ctx.lineWidth = stroke.isEraser ? stroke.size * 2.5 : stroke.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.points.length === 1) {
    const p = stroke.points[0];
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, (ctx.lineWidth || 2) / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);

  if (stroke.points.length === 2) {
    ctx.lineTo(stroke.points[1].x * width, stroke.points[1].y * height);
  } else {
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const midX = ((stroke.points[i].x + stroke.points[i + 1].x) / 2) * width;
      const midY = ((stroke.points[i].y + stroke.points[i + 1].y) / 2) * height;
      ctx.quadraticCurveTo(
        stroke.points[i].x * width,
        stroke.points[i].y * height,
        midX,
        midY,
      );
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x * width, last.y * height);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Collaborative Business Presentation Canvas (Whiteboard + Live Code tabs).
 * Supports embedded Stage Mode (alongside participant rail/strip) as well as
 * transparent annotation overlay over Screen Share.
 */
export function CallWhiteboardOverlay({
  open,
  embedded = false,
  overVideo = false,
  initialTab = 'whiteboard',
  onTabChange,
  onClose,
  onStroke,
  onClear,
  onShareBoard,
  remoteStroke,
  remoteClearTick,
  codeContent = '',
  onCodeChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const localStrokeIdRef = useRef<string | null>(null);
  const activeStrokeRef = useRef<StrokeRecord | null>(null);
  const strokesRef = useRef<StrokeRecord[]>([]);
  const redoStackRef = useRef<StrokeRecord[]>([]);
  const remoteMapRef = useRef<Map<string, StrokeRecord>>(new Map());
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  const [activeTab, setActiveTab] = useState<'whiteboard' | 'code'>(initialTab);

  const selectTab = (tab: 'whiteboard' | 'code') => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };
  const [color, setColor] = useState('#22d3ee');
  const [brushSize, setBrushSize] = useState<number>(5);
  const [isEraser, setIsEraser] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(strokesRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  const redrawAll = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const { w, h } = sizeRef.current;
    ctx.clearRect(0, 0, w, h);
    for (const s of strokesRef.current) {
      renderStrokePath(ctx, w, h, s);
    }
    if (activeStrokeRef.current) {
      renderStrokePath(ctx, w, h, activeStrokeRef.current);
    }
    remoteMapRef.current.forEach((rs) => {
      renderStrokePath(ctx, w, h, rs);
    });
  }, []);

  useEffect(() => {
    if (!open || activeTab !== 'whiteboard') return;
    const resize = () => {
      const c = canvasRef.current;
      const box = containerRef.current;
      if (!c) return;
      const dpr = Math.max(window.devicePixelRatio || 1, 1);
      const rect = (embedded || overVideo) && box ? box.getBoundingClientRect() : null;
      const w = rect && rect.width > 0 ? rect.width : window.innerWidth;
      const h = rect && rect.height > 0 ? rect.height : window.innerHeight;
      sizeRef.current = { w, h };
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      redrawAll();
    };
    resize();
    window.addEventListener('resize', resize);
    const ro = typeof ResizeObserver !== 'undefined' && containerRef.current
      ? new ResizeObserver(() => resize())
      : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    return () => {
      window.removeEventListener('resize', resize);
      ro?.disconnect();
    };
  }, [open, embedded, overVideo, activeTab, redrawAll]);

  useEffect(() => {
    if (!open || !remoteStroke) return;
    const id = remoteStroke.strokeId || 'remote-default';
    const map = remoteMapRef.current;

    if (remoteStroke.isEnd) {
      const finished = map.get(id);
      if (finished) {
        strokesRef.current.push(finished);
        map.delete(id);
        syncHistoryFlags();
      }
      return;
    }

    let rec = map.get(id);
    if (!rec || remoteStroke.isStart) {
      rec = {
        id,
        color: remoteStroke.color,
        size: remoteStroke.size,
        isEraser: Boolean(remoteStroke.isEraser),
        points: [{ x: remoteStroke.x0, y: remoteStroke.y0 }],
      };
      map.set(id, rec);
    }
    rec.points.push({ x: remoteStroke.x1, y: remoteStroke.y1 });
    redrawAll();
  }, [open, remoteStroke, redrawAll, syncHistoryFlags]);

  useEffect(() => {
    if (!open) return;
    strokesRef.current = [];
    redoStackRef.current = [];
    remoteMapRef.current.clear();
    activeStrokeRef.current = null;
    syncHistoryFlags();
    redrawAll();
  }, [open, remoteClearTick, redrawAll, syncHistoryFlags]);

  if (!open) return null;

  const getNorm = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / Math.max(rect.width, 1),
      y: (e.clientY - rect.top) / Math.max(rect.height, 1),
    };
  };

  const finishLocalStroke = () => {
    if (drawingRef.current && activeStrokeRef.current && localStrokeIdRef.current) {
      const finished = activeStrokeRef.current;
      const lastPt = finished.points[finished.points.length - 1];
      strokesRef.current.push(finished);
      redoStackRef.current = [];
      syncHistoryFlags();
      onStroke({
        strokeId: localStrokeIdRef.current,
        isEnd: true,
        isEraser: finished.isEraser,
        x0: lastPt.x,
        y0: lastPt.y,
        x1: lastPt.x,
        y1: lastPt.y,
        color: finished.color,
        size: finished.size,
      });
    }
    drawingRef.current = false;
    localStrokeIdRef.current = null;
    activeStrokeRef.current = null;
  };

  const handleUndo = () => {
    const last = strokesRef.current.pop();
    if (!last) return;
    redoStackRef.current.push(last);
    syncHistoryFlags();
    redrawAll();
  };

  const handleRedo = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    strokesRef.current.push(next);
    syncHistoryFlags();
    redrawAll();
  };

  const handleClear = () => {
    if (activeTab === 'code') {
      onCodeChange?.('');
      return;
    }
    strokesRef.current = [];
    redoStackRef.current = [];
    remoteMapRef.current.clear();
    activeStrokeRef.current = null;
    syncHistoryFlags();
    redrawAll();
    onClear();
  };

  const toolbar = (
    <div
      className={
        embedded
          ? 'w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-zinc-950/95 border-b border-white/10 shrink-0'
          : 'w-full flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 bg-zinc-950/90 border-b border-white/10 backdrop-blur-xl shrink-0'
      }
    >
      {/* Whiteboard / Code Tabs */}
      <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded-full border border-white/10">
        <button
          type="button"
          data-no-global-motion
          onClick={() => selectTab('whiteboard')}
          className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 transition ${
            activeTab === 'whiteboard' ? 'bg-cyan-400 text-black' : 'text-white/75 hover:text-white'
          }`}
        >
          <PenTool className="h-3 w-3" /> Whiteboard
        </button>
        <button
          type="button"
          data-no-global-motion
          onClick={() => selectTab('code')}
          className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 transition ${
            activeTab === 'code' ? 'bg-cyan-400 text-black' : 'text-white/75 hover:text-white'
          }`}
        >
          <Code2 className="h-3 w-3" /> Code
        </button>
      </div>

      {/* Drawing controls when on Whiteboard tab */}
      {activeTab === 'whiteboard' && (
        <div className="flex flex-wrap items-center gap-1">
          {COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              data-no-global-motion
              onClick={() => {
                setIsEraser(false);
                setColor(hex);
              }}
              style={{ backgroundColor: hex }}
              className={`h-4 w-4 sm:h-5 sm:w-5 rounded-full transition shrink-0 ${
                !isEraser && color === hex ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
              }`}
              aria-label={`Color ${hex}`}
            />
          ))}

          <div className="h-4 w-px bg-white/20 mx-0.5" />

          {THICKNESSES.map((t) => (
            <button
              key={t.label}
              type="button"
              data-no-global-motion
              onClick={() => setBrushSize(t.size)}
              title={`${t.label} brush`}
              aria-label={`${t.label} brush`}
              className={`h-6 w-6 sm:h-7 sm:w-7 rounded-full flex items-center justify-center transition ${
                brushSize === t.size ? 'bg-white/25 ring-1 ring-white' : 'hover:bg-white/15'
              }`}
            >
              <span className={`${t.dot} rounded-full bg-white`} />
            </button>
          ))}

          <div className="h-4 w-px bg-white/20 mx-0.5" />

          <Button
            size="icon"
            variant="ghost"
            className={`h-6 w-6 sm:h-7 sm:w-7 rounded-full transition ${
              isEraser ? 'bg-amber-400 text-black hover:bg-amber-300' : 'text-white/90 hover:bg-white/15'
            }`}
            onClick={() => setIsEraser((v) => !v)}
            title={isEraser ? 'Switch to Brush' : 'Eraser'}
            aria-label="Eraser"
          >
            <Eraser className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={!canUndo}
            className="h-6 w-6 sm:h-7 sm:w-7 rounded-full text-white/90 hover:bg-white/15 disabled:opacity-30"
            onClick={handleUndo}
            title="Undo"
            aria-label="Undo"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={!canRedo}
            className="h-6 w-6 sm:h-7 sm:w-7 rounded-full text-white/90 hover:bg-white/15 disabled:opacity-30"
            onClick={handleRedo}
            title="Redo"
            aria-label="Redo"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* Right actions: Share Board + Clear + Close */}
      <div className="flex items-center gap-1">
        {activeTab === 'code' && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 rounded-full text-[11px] text-white/85 hover:bg-white/15 gap-1"
            onClick={() => {
              void navigator.clipboard?.writeText(codeContent);
              toast.success('Copied code to clipboard');
            }}
          >
            <Copy className="h-3 w-3" /> Copy
          </Button>
        )}
        {onShareBoard && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2.5 rounded-full text-[11px] font-medium bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-400/30 gap-1"
            onClick={onShareBoard}
            title="Share board with all participants"
          >
            <Share2 className="h-3 w-3" />
            <span className="hidden sm:inline">Share Board</span>
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7 rounded-full text-white/90 hover:bg-white/15"
          onClick={handleClear}
          title="Clear board"
          aria-label="Clear board"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7 rounded-full text-white/90 hover:bg-white/15"
          onClick={onClose}
          title="Close canvas"
          aria-label="Close canvas"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );

  if (embedded) {
    return (
      <div className="w-full h-full flex flex-col rounded-2xl overflow-hidden bg-[#0c0e16] border border-white/15 shadow-2xl">
        {toolbar}
        <div ref={containerRef} className="relative flex-1 min-h-0 w-full overflow-hidden">
          {activeTab === 'whiteboard' ? (
            <canvas
              ref={canvasRef}
              style={{ touchAction: 'none' }}
              className="w-full h-full touch-none cursor-crosshair bg-[#0a0c13] select-none"
              onTouchStart={(e) => e.preventDefault()}
              onTouchMove={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.preventDefault();
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                const pt = getNorm(e);
                const strokeId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                drawingRef.current = true;
                localStrokeIdRef.current = strokeId;
                activeStrokeRef.current = {
                  id: strokeId,
                  color,
                  size: brushSize,
                  isEraser,
                  points: [pt],
                };
                redrawAll();
                onStroke({
                  strokeId,
                  isStart: true,
                  isEraser,
                  x0: pt.x,
                  y0: pt.y,
                  x1: pt.x,
                  y1: pt.y,
                  color,
                  size: brushSize,
                });
              }}
              onPointerMove={(e) => {
                e.preventDefault();
                if (!drawingRef.current || !activeStrokeRef.current || !localStrokeIdRef.current) return;
                const prev = activeStrokeRef.current.points[activeStrokeRef.current.points.length - 1];
                const next = getNorm(e);
                activeStrokeRef.current.points.push(next);
                redrawAll();
                onStroke({
                  strokeId: localStrokeIdRef.current,
                  isEraser: activeStrokeRef.current.isEraser,
                  x0: prev.x,
                  y0: prev.y,
                  x1: next.x,
                  y1: next.y,
                  color: activeStrokeRef.current.color,
                  size: activeStrokeRef.current.size,
                });
              }}
              onPointerUp={finishLocalStroke}
              onPointerCancel={finishLocalStroke}
              onPointerLeave={finishLocalStroke}
            />
          ) : (
            <textarea
              value={codeContent}
              onChange={(e) => onCodeChange?.(e.target.value)}
              placeholder="// Collaborative Code & Business Notes — edits sync live with call participants..."
              spellCheck={false}
              className="w-full h-full resize-none bg-[#0a0c13] text-emerald-100 font-mono text-xs sm:text-sm p-4 focus:outline-none thin-scroll"
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${
        overVideo ? 'absolute inset-0 z-20 flex flex-col' : 'fixed inset-0 z-[164] flex flex-col'
      } pointer-events-auto`}
      style={{ touchAction: 'none' }}
    >
      {toolbar}
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full overflow-hidden">
        {activeTab === 'whiteboard' ? (
          <canvas
            ref={canvasRef}
            style={{ touchAction: 'none' }}
            className="w-full h-full touch-none cursor-crosshair bg-black/10 select-none"
            onTouchStart={(e) => e.preventDefault()}
            onTouchMove={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
              const pt = getNorm(e);
              const strokeId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
              drawingRef.current = true;
              localStrokeIdRef.current = strokeId;
              activeStrokeRef.current = {
                id: strokeId,
                color,
                size: brushSize,
                isEraser,
                points: [pt],
              };
              redrawAll();
              onStroke({
                strokeId,
                isStart: true,
                isEraser,
                x0: pt.x,
                y0: pt.y,
                x1: pt.x,
                y1: pt.y,
                color,
                size: brushSize,
              });
            }}
            onPointerMove={(e) => {
              e.preventDefault();
              if (!drawingRef.current || !activeStrokeRef.current || !localStrokeIdRef.current) return;
              const prev = activeStrokeRef.current.points[activeStrokeRef.current.points.length - 1];
              const next = getNorm(e);
              activeStrokeRef.current.points.push(next);
              redrawAll();
              onStroke({
                strokeId: localStrokeIdRef.current,
                isEraser: activeStrokeRef.current.isEraser,
                x0: prev.x,
                y0: prev.y,
                x1: next.x,
                y1: next.y,
                color: activeStrokeRef.current.color,
                size: activeStrokeRef.current.size,
              });
            }}
            onPointerUp={finishLocalStroke}
            onPointerCancel={finishLocalStroke}
            onPointerLeave={finishLocalStroke}
          />
        ) : (
          <textarea
            value={codeContent}
            onChange={(e) => onCodeChange?.(e.target.value)}
            placeholder="// Collaborative Code & Business Notes — edits sync live with call participants..."
            spellCheck={false}
            className="w-full h-full resize-none bg-[#0a0c13]/95 text-emerald-100 font-mono text-xs sm:text-sm p-4 focus:outline-none thin-scroll"
          />
        )}
      </div>
    </div>
  );
}
