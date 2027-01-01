import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Redo2, Trash2, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
  onClose: () => void;
  onStroke: (segment: StrokeSegment) => void;
  onClear: () => void;
  remoteStroke: StrokeSegment | null;
  remoteClearTick: number;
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
    // Smooth quadratic Bezier interpolation between consecutive points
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
 * Toggleable transparent collaborative whiteboard overlay for live calls.
 * Uses high-DPI canvas scaling, touch-action: none, pointer events, and
 * quadratic Bezier smoothing so mobile finger drawing is silky smooth.
 */
export function CallWhiteboardOverlay({
  open,
  onClose,
  onStroke,
  onClear,
  remoteStroke,
  remoteClearTick,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const localStrokeIdRef = useRef<string | null>(null);
  const activeStrokeRef = useRef<StrokeRecord | null>(null);
  const strokesRef = useRef<StrokeRecord[]>([]);
  const redoStackRef = useRef<StrokeRecord[]>([]);
  const remoteMapRef = useRef<Map<string, StrokeRecord>>(new Map());
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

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

  // Resize canvas with high-DPI devicePixelRatio scaling
  useEffect(() => {
    if (!open) return;
    const resize = () => {
      const c = canvasRef.current;
      if (!c) return;
      const dpr = Math.max(window.devicePixelRatio || 1, 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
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
    return () => window.removeEventListener('resize', resize);
  }, [open, redrawAll]);

  // Apply incoming remote stroke smoothly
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

  // Remote clear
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
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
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
    strokesRef.current = [];
    redoStackRef.current = [];
    remoteMapRef.current.clear();
    activeStrokeRef.current = null;
    syncHistoryFlags();
    redrawAll();
    onClear();
  };

  return (
    <div className="fixed inset-0 z-[164] pointer-events-auto" style={{ touchAction: 'none' }}>
      <canvas
        ref={canvasRef}
        style={{ touchAction: 'none' }}
        className="w-full h-full touch-none cursor-crosshair bg-black/15 select-none"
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

      {/* Compact Floating Palette + Editing Tools */}
      <div className="absolute top-16 left-1/2 -translate-x-1/2 max-w-[95vw] flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-2xl sm:rounded-full bg-black/80 border border-white/15 backdrop-blur-xl shadow-2xl">
        {/* Colors */}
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

        <div className="h-4 w-px bg-white/20 mx-0.5" />

        {/* Brush Thickness (Thin / Medium / Thick) */}
        <div className="flex items-center gap-1">
          {THICKNESSES.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => setBrushSize(t.size)}
              title={`${t.label} brush`}
              aria-label={`${t.label} brush`}
              className={`h-7 w-7 rounded-full flex items-center justify-center transition ${
                brushSize === t.size ? 'bg-white/25 ring-1 ring-white' : 'hover:bg-white/15'
              }`}
            >
              <span className={`${t.dot} rounded-full bg-white`} />
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-white/20 mx-0.5" />

        {/* Eraser Toggle */}
        <Button
          size="icon"
          variant="ghost"
          className={`h-7 w-7 rounded-full transition ${
            isEraser ? 'bg-amber-400 text-black hover:bg-amber-300' : 'text-white/90 hover:bg-white/15'
          }`}
          onClick={() => setIsEraser((v) => !v)}
          title={isEraser ? 'Switch to Brush' : 'Eraser'}
          aria-label="Eraser"
        >
          <Eraser className="h-3.5 w-3.5" />
        </Button>

        {/* Undo / Redo */}
        <Button
          size="icon"
          variant="ghost"
          disabled={!canUndo}
          className="h-7 w-7 rounded-full text-white/90 hover:bg-white/15 disabled:opacity-30"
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
          className="h-7 w-7 rounded-full text-white/90 hover:bg-white/15 disabled:opacity-30"
          onClick={handleRedo}
          title="Redo"
          aria-label="Redo"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </Button>

        {/* Clear All */}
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

        {/* Close */}
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7 rounded-full text-white/90 hover:bg-white/15"
          onClick={onClose}
          title="Close sketch"
          aria-label="Close sketch"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
