import { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface StrokeSegment {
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
 * Coordinates are normalized (0..1) so strokes align cleanly across mobile & desktop screens.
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
  const lastRef = useRef<{ x: number; y: number } | null>(null);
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

  const drawSegment = (seg: StrokeSegment) => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = seg.color;
    ctx.lineWidth = seg.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(seg.x0 * c.width, seg.y0 * c.height);
    ctx.lineTo(seg.x1 * c.width, seg.y1 * c.height);
    ctx.stroke();
  };

  useEffect(() => {
    if (open && remoteStroke) {
      drawSegment(remoteStroke);
    }
  }, [open, remoteStroke]);

  useEffect(() => {
    if (!open) return;
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx?.clearRect(0, 0, c.width, c.height);
  }, [open, remoteClearTick]);

  if (!open) return null;

  const getNorm = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  };

  const handleClear = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    onClear();
  };

  return (
    <div className="fixed inset-0 z-[164] pointer-events-auto">
      <canvas
        ref={canvasRef}
        className="w-full h-full touch-none cursor-crosshair bg-black/15"
        onPointerDown={(e) => {
          drawingRef.current = true;
          lastRef.current = getNorm(e);
        }}
        onPointerMove={(e) => {
          if (!drawingRef.current || !lastRef.current) return;
          const next = getNorm(e);
          const seg: StrokeSegment = {
            x0: lastRef.current.x,
            y0: lastRef.current.y,
            x1: next.x,
            y1: next.y,
            color,
            size: 3.5,
          };
          drawSegment(seg);
          onStroke(seg);
          lastRef.current = next;
        }}
        onPointerUp={() => {
          drawingRef.current = false;
          lastRef.current = null;
        }}
        onPointerCancel={() => {
          drawingRef.current = false;
          lastRef.current = null;
        }}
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
