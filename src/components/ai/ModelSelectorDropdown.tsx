import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Brain, Check, ChevronDown, Code2, Eye, Key, Rocket, Sparkles, Zap } from 'lucide-react';
import { AveriaCustomKeyModel, maskGeminiKey } from '@/lib/genesisDirectEngine';

export type AveriaStudioModelId = 'ignite' | 'synthesis' | 'intelligence' | 'genesis' | 'aegis' | 'aurex';

export interface ActiveModelState {
  source: 'averia' | 'custom_gemini';
  id: string;
  label: string;
  subtitle?: string;
}

export interface AveriaStudioModelDef {
  id: AveriaStudioModelId;
  label: string;
  subtitle: string;
  dotClass: string;
  badge?: string;
  badgeClass?: string;
  accentBorderClass?: string;
  iconBgClass?: string;
  modes?: Array<'chat' | 'task'>;
}

export const AVERIA_STUDIO_MODELS: AveriaStudioModelDef[] = [
  {
    id: 'aegis',
    label: 'Aegis',
    subtitle: 'Custom Averia model • Hinglish & Code',
    dotClass: 'bg-emerald-400',
    badge: 'Fast Coder • Builder',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    accentBorderClass: 'border-emerald-400/35 bg-emerald-500/[0.08]',
    iconBgClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25',
    modes: ['chat', 'task'],
  },
  {
    id: 'aurex',
    label: 'Aurex',
    subtitle: 'Deep step-by-step reasoning engine',
    dotClass: 'bg-violet-400',
    badge: 'Deep Reasoning • Math & Logic',
    badgeClass: 'bg-violet-500/15 text-amber-200 border-violet-400/35',
    accentBorderClass: 'border-violet-400/35 bg-violet-500/[0.08]',
    iconBgClass: 'bg-gradient-to-br from-violet-500/25 to-amber-500/20 text-amber-200 border-violet-400/30',
    modes: ['chat'],
  },
  {
    id: 'ignite',
    label: 'Ignite',
    subtitle: 'Fast daily chat & instant help',
    dotClass: 'bg-yellow-400',
    iconBgClass: 'bg-yellow-500/15 text-yellow-300 border-yellow-400/25',
    modes: ['chat'],
  },
  {
    id: 'synthesis',
    label: 'Synthesis',
    subtitle: 'Creative image & media generation',
    dotClass: 'bg-purple-400',
    iconBgClass: 'bg-purple-500/15 text-purple-300 border-purple-400/25',
    modes: ['chat'],
  },
  {
    id: 'intelligence',
    label: 'Intelligence',
    subtitle: 'Deep pixel-to-pixel & fact forensics',
    dotClass: 'bg-cyan-400',
    iconBgClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/25',
    modes: ['chat'],
  },
  {
    id: 'genesis',
    label: 'Genesis',
    subtitle: 'Multi-file agent & fast app builder',
    dotClass: 'bg-emerald-400',
    iconBgClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25',
    modes: ['chat', 'task'],
  },
];

function ModelGlyph({ id, className = 'h-3.5 w-3.5' }: { id: AveriaStudioModelId; className?: string }) {
  if (id === 'aegis') return <Code2 className={className} />;
  if (id === 'aurex') return <Brain className={className} />;
  if (id === 'ignite') return <Zap className={className} />;
  if (id === 'synthesis') return <Sparkles className={className} />;
  if (id === 'intelligence') return <Eye className={className} />;
  return <Rocket className={className} />;
}

export const DEFAULT_ACTIVE_MODEL: ActiveModelState = {
  source: 'averia',
  id: 'aegis',
  label: AVERIA_STUDIO_MODELS[0].label,
  subtitle: AVERIA_STUDIO_MODELS[0].subtitle,
};

interface ModelSelectorDropdownProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeModel: ActiveModelState;
  onSelectAveriaModel: (model: AveriaStudioModelDef) => void;
  onSelectCustomGeminiModel: (model: AveriaCustomKeyModel) => void;
  activeCustomKey: string | null;
  customKeyModels: AveriaCustomKeyModel[];
  loadingCustomModels: boolean;
  onOpenManageApiKey: () => void;
  preferPlacement?: 'up' | 'down';
  triggerClassName?: string;
  disabled?: boolean;
  activeModeContext?: 'chat' | 'task';
}

interface PopupPosition {
  top?: number;
  bottom?: number;
  left: number;
  maxHeight: number;
  placement: 'up' | 'down';
}

export const ModelSelectorDropdown: React.FC<ModelSelectorDropdownProps> = ({
  open,
  onOpenChange,
  activeModel,
  onSelectAveriaModel,
  onSelectCustomGeminiModel,
  activeCustomKey,
  customKeyModels,
  loadingCustomModels,
  onOpenManageApiKey,
  preferPlacement = 'up',
  triggerClassName = '',
  disabled = false,
  activeModeContext = 'chat',
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<PopupPosition | null>(null);

  useEffect(() => {
    if (disabled && open) {
      onOpenChange(false);
    }
  }, [disabled, open, onOpenChange]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;

    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 8;
    const popupWidth = vw >= 640 ? 340 : Math.min(320, vw - margin * 2);
    const maxCap = Math.min(460, Math.floor(vh * 0.68));

    const spaceAbove = Math.max(120, rect.top - margin - gap);
    const spaceBelow = Math.max(120, vh - rect.bottom - margin - gap);

    let placement: 'up' | 'down' = preferPlacement;
    if (preferPlacement === 'up') {
      if (spaceAbove < 280 && spaceBelow > spaceAbove) {
        placement = 'down';
      }
    } else {
      if (spaceBelow < 280 && spaceAbove > spaceBelow) {
        placement = 'up';
      }
    }

    const availableSpace = placement === 'up' ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(220, Math.min(maxCap, availableSpace));

    const rawLeft = rect.right - popupWidth;
    const left = Math.max(margin, Math.min(rawLeft, vw - popupWidth - margin));

    if (placement === 'up') {
      setPos({
        bottom: vh - rect.top + gap,
        left,
        maxHeight,
        placement,
      });
    } else {
      setPos({
        top: rect.bottom + gap,
        left,
        maxHeight,
        placement,
      });
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, activeCustomKey, customKeyModels.length, preferPlacement]);

  useEffect(() => {
    if (!open) return;
    const handleReposition = () => updatePosition();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onOpenChange]);

  const activeAveriaDef =
    activeModel.source === 'averia'
      ? AVERIA_STUDIO_MODELS.find(m => m.id === activeModel.id) || AVERIA_STUDIO_MODELS[0]
      : null;

  const popupContent = (
    <AnimatePresence>
      {open && pos && (
        <>
          <div
            className="fixed inset-0 z-[90]"
            onClick={() => onOpenChange(false)}
            aria-hidden="true"
          />
          <motion.div
            initial={{ opacity: 0, y: pos.placement === 'up' ? 8 : -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: pos.placement === 'up' ? 8 : -8, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              maxHeight: `${pos.maxHeight}px`,
            }}
            className="z-[100] w-[320px] sm:w-[340px] max-h-[min(460px,68vh)] flex flex-col overflow-hidden bg-[#1e1f20]/95 backdrop-blur-xl border border-white/10 shadow-2xl rounded-2xl"
            role="menu"
            aria-label="Select Model"
          >
            {/* Pinned Header */}
            <div className="shrink-0 px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between">
              <span className="text-[11px] font-semibold text-zinc-300 uppercase tracking-wider">
                Select Model
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-zinc-400">
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                {activeModeContext === 'task' ? 'Task Mode' : 'Chat Mode'}
              </span>
            </div>

            {/* Scrollable Middle Model List */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-1.5 space-y-1 thin-scroll">
              <div className="px-2.5 pt-1 pb-0.5">
                <p className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                  AVERIA STUDIO MODELS
                </p>
              </div>
              <div className="space-y-1">
                {AVERIA_STUDIO_MODELS.filter(m =>
                  activeModeContext === 'task' ? m.id !== 'aurex' : true
                ).map(m => {
                  const isActive = activeModel.source === 'averia' && activeModel.id === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-compact-pill
                      data-no-dark
                      data-preserve-global-button
                      data-no-global-motion
                      role="menuitemradio"
                      aria-checked={isActive}
                      onClick={() => {
                        onSelectAveriaModel(m);
                        onOpenChange(false);
                      }}
                      className={`w-full flex items-start gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-all ${
                        isActive
                          ? m.accentBorderClass || 'border-white/15 bg-white/10 text-white'
                          : 'border-transparent text-zinc-200 hover:bg-white/[0.07] hover:border-white/10 hover:text-white'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                          m.iconBgClass || 'bg-white/10 text-zinc-200 border-white/10'
                        }`}
                      >
                        <ModelGlyph id={m.id} className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs text-white leading-tight">
                            {m.label}
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            {m.modes && (
                              <span className="text-[9px] font-medium text-zinc-400 uppercase tracking-wide">
                                {m.modes.length === 2 ? 'Chat & Task' : 'Chat Only'}
                              </span>
                            )}
                            {isActive && <Check className="h-3.5 w-3.5 text-white shrink-0" />}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 leading-snug mt-0.5 truncate">
                          {m.subtitle}
                        </div>
                        {m.badge && (
                          <span
                            className={`inline-flex items-center mt-1.5 px-1.5 py-0.5 rounded-md border text-[9.5px] font-medium leading-none ${
                              m.badgeClass || 'bg-white/10 text-zinc-300 border-white/15'
                            }`}
                          >
                            {m.badge}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Conditional Section 2: Only visible when user connects a valid custom Gemini API key */}
              {activeCustomKey && (
                <div className="pt-2 mt-1.5 border-t border-white/[0.08]">
                  <div className="px-2.5 pb-1 flex items-center justify-between">
                    <p className="text-[10px] font-semibold text-indigo-300/90 uppercase tracking-wider">
                      CUSTOM GEMINI API KEY MODELS
                    </p>
                    {loadingCustomModels && (
                      <span className="text-[10px] text-indigo-400">Loading...</span>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {customKeyModels.map(gm => {
                      const isActive =
                        activeModel.source === 'custom_gemini' && activeModel.id === gm.id;
                      return (
                        <button
                          key={gm.id}
                          type="button"
                          data-compact-pill
                          data-no-dark
                          data-preserve-global-button
                          data-no-global-motion
                          role="menuitemradio"
                          aria-checked={isActive}
                          onClick={() => {
                            onSelectCustomGeminiModel(gm);
                            onOpenChange(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition-colors ${
                            isActive
                              ? 'bg-indigo-500/20 text-white ring-1 ring-indigo-400/30'
                              : 'text-zinc-200 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <span className="w-4 flex items-center justify-center shrink-0">
                            {isActive && <Check className="h-3.5 w-3.5 text-indigo-300" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-xs text-white flex items-center gap-1.5">
                              <span className="truncate">{gm.label}</span>
                              <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/25 text-indigo-300 text-[9px] font-semibold shrink-0">
                                Custom Key
                              </span>
                            </div>
                            <div className="text-[10.5px] text-zinc-400 truncate mt-0.5">
                              {gm.id}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Pinned Footer */}
            <div className="shrink-0 border-t border-white/[0.08] p-1.5 bg-white/[0.02]">
              <button
                type="button"
                data-compact-pill
                onClick={() => {
                  onOpenChange(false);
                  onOpenManageApiKey();
                }}
                className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl hover:bg-white/[0.07] text-left transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Key
                    className={`h-3.5 w-3.5 shrink-0 ${
                      activeCustomKey ? 'text-emerald-400' : 'text-zinc-400'
                    }`}
                  />
                  <span className="text-xs font-medium text-zinc-200">Manage API Key</span>
                </div>
                <span
                  className={`text-[10.5px] font-medium truncate ${
                    activeCustomKey ? 'text-emerald-400' : 'text-zinc-500'
                  }`}
                >
                  {activeCustomKey ? `Connected (${maskGeminiKey(activeCustomKey)})` : 'Not connected'}
                </span>
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-compact-pill
        disabled={disabled}
        onClick={() => {
          if (!disabled) onOpenChange(!open);
        }}
        className={`${
          triggerClassName ||
          'inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-foreground transition max-w-[180px]'
        } ${disabled ? 'opacity-60 cursor-not-allowed pointer-events-none' : ''}`}
        title={disabled ? 'Model locked while response is streaming' : 'Select Averia model'}
        aria-label="Select Averia model"
        aria-expanded={open}
      >
        {activeModel.source === 'custom_gemini' ? (
          <Key className="w-3 h-3 text-indigo-400 shrink-0" />
        ) : (
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              activeAveriaDef?.dotClass || 'bg-yellow-400'
            }`}
          />
        )}
        <span className="truncate">{activeModel.label}</span>
        <ChevronDown className="h-3 w-3 opacity-70 shrink-0" />
      </button>
      {typeof document !== 'undefined' ? createPortal(popupContent, document.body) : null}
    </div>
  );
};
