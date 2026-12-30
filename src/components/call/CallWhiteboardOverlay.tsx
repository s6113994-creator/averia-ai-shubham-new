import { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface StrokeSegment {
  strokeId?: string;
  isStart?: boolean;
  isEnd?: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  size: number;
}

const COLORS = ['#ffffff', '#22d3ee', '#10b981', '#facc15', '#f43f5e', '#a855f7'];

interface Props {
  open: boolean;
  onClose: () => void;
  onStroke: (segment: StrokeSegment) => void;
  onClear: () => void;
  remoteStroke: StrokeSegment | null;
  remoteClearTick: number;
}

/**
 * Toggleable transparent collaborative whiteboard overlay for live calls.
 * Coordinates are normalized (0..1) and tracks lastPoint per stroke so fast
 * mouse/touch moves always render continuous unbroken lines.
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
  const lastLocalPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastRemotePointsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const [color, setColor] = useState('#22d3ee');

  // Resize canvas to match viewport crispness
  useEffect(() => {
    if (!open) return;
    const resize = () => {
      const c = canvasRef.current;
      if (!c) return;
      c.width = window.innerWidth;
      c.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [open]);

  const drawContinuousSegment = (
    lastX: number,
    lastY: number,
    currX: number,
    currY: number,
    strokeColor: string,
    strokeSize: number,
  ) => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeSize;
    ctx.beginPath();
    ctx.moveTo(lastX * c.width, lastY * c.height);
    ctx.lineTo(currX * c.width, currY * c.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  };

  useEffect(() => {
    if (!open || !remoteStroke) return;
    const id = remoteStroke.strokeId || 'remote-default';
    const map = lastRemotePointsRef.current;

    if (remoteStroke.isEnd) {
      map.delete(id);
      return;
    }

    const prev = remoteStroke.isStart ? null : map.get(id);
    const lastX = prev ? prev.x : remoteStroke.x0;
    const lastY = prev ? prev.y : remoteStroke.y0;
    const currX = remoteStroke.x1;
    const currY = remoteStroke.y1;

    drawContinuousSegment(lastX, lastY, currX, currY, remoteStroke.color, remoteStroke.size);
    map.set(id, { x: currX, y: currY });
  }, [open, remoteStroke]);

  useEffect(() => {
    if (!open) return;
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx?.clearRect(0, 0, c.width, c.height);
    lastRemotePointsRef.current.clear();
  }, [open, remoteClearTick]);

  if (!open) return null;

  const getNorm = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  };

  const finishLocalStroke = () => {
    if (drawingRef.current && localStrokeIdRef.current && lastLocalPointRef.current) {
      const p = lastLocalPointRef.current;
      onStroke({
        strokeId: localStrokeIdRef.current,
        isEnd: true,
        x0: p.x,
        y0: p.y,
        x1: p.x,
        y1: p.y,
        color,
        size: 3.5,
      });
    }
    drawingRef.current = false;
    localStrokeIdRef.current = null;
    lastLocalPointRef.current = null;
  };

  const handleClear = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    lastRemotePointsRef.current.clear();
    onClear();
  };

  return (
    <div className="fixed inset-0 z-[164] pointer-events-auto">
      <canvas
        ref={canvasRef}
        className="w-full h-full touch-none cursor-crosshair bg-black/15"
        onPointerDown={(e) => {
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
          const pt = getNorm(e);
          const strokeId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          drawingRef.current = true;
          localStrokeIdRef.current = strokeId;
          lastLocalPointRef.current = pt;

          // Draw an immediate round cap so taps show cleanly without broken dots
          drawContinuousSegment(pt.x, pt.y, pt.x + 0.0001, pt.y + 0.0001, color, 3.5);
          onStroke({
            strokeId,
            isStart: true,
            x0: pt.x,
            y0: pt.y,
            x1: pt.x + 0.0001,
            y1: pt.y + 0.0001,
            color,
            size: 3.5,
          });
        }}
        onPointerMove={(e) => {
          if (!drawingRef.current || !lastLocalPointRef.current || !localStrokeIdRef.current) return;
          const next = getNorm(e);
          const last = lastLocalPointRef.current;
          drawContinuousSegment(last.x, last.y, next.x, next.y, color, 3.5);
          onStroke({
            strokeId: localStrokeIdRef.current,
            x0: last.x,
            y0: last.y,
            x1: next.x,
            y1: next.y,
            color,
            size: 3.5,
          });
          lastLocalPointRef.current = next;
        }}
        onPointerUp={finishLocalStroke}
        onPointerCancel={finishLocalStroke}
        onPointerLeave={finishLocalStroke}
      />

      {/* Compact Floating Palette */}
      <div className="absolute top-16 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-2 rounded-full bg-black/75 border border-white/15 backdrop-blur-xl shadow-2xl">
        {COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => setColor(hex)}
            style={{ backgroundColor: hex }}
            className={`h-5 w-5 rounded-full transition ${
              color === hex ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
            }`}
            aria-label={`Color ${hex}`}
          />
        ))}
        <div className="h-4 w-px bg-white/20 mx-0.5" />
        <Button size="icon" variant="ghost" className="h-7 w-7 rounded-full text-white/90 hover:bg-white/15" onClick={handleClear} title="Clear board">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
        <Button size="icon" variant="ghost" className="h-7 w-7 rounded-full text-white/90 hover:bg-white/15" onClick={onClose} title="Close sketch">
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
