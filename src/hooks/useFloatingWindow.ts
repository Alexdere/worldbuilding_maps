import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type FloatingResizeEdge = 'n' | 's' | 'e' | 'w' | 'se' | 'sw' | 'ne' | 'nw';

export interface FloatingWindowOptions {
  /** Unique persistence key (e.g. 'map-chat', 'layers-rail', 'entity-inspector') */
  id: string;
  /** Default docked corner used to calculate default (left, top) before the user drags it */
  defaultAnchor: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  defaultWidth: number;
  /** Default height in px; omit or pass 'fill' to stretch from topOffset to bottomOffset */
  defaultHeight?: number | 'fill';
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  /** Default margins from viewport edges when docked */
  topOffset?: number;
  bottomOffset?: number;
  leftOffset?: number;
  rightOffset?: number;
  /** Initial minimized state if nothing persisted */
  defaultMinimized?: boolean;
  /** Optional base z-index (default 28) */
  baseZIndex?: number;
  /** Callback when width changes (e.g. for sibling dock coordination) */
  onWidthChange?: (width: number) => void;
}

interface PersistedWindowLayout {
  left: number | null;
  top: number | null;
  width: number;
  height: number | null;
  minimized: boolean;
}

const STORAGE_PREFIX = 'atlas_floating_win_v1_';
const RESET_EVENT_NAME = 'atlas-reset-floating-panels';

let globalZCounter = 32;

export function resetAllFloatingWindows(): void {
  if (typeof window === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) keys.push(k);
    }
    for (const k of keys) window.localStorage.removeItem(k);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(RESET_EVENT_NAME));
}

function getViewport(): { vw: number; vh: number } {
  if (typeof window === 'undefined') return { vw: 1280, vh: 800 };
  return {
    vw: Math.max(320, window.innerWidth || 1280),
    vh: Math.max(320, window.innerHeight || 800),
  };
}

function loadLayout(id: string): Partial<PersistedWindowLayout> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${id}`);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PersistedWindowLayout>;
  } catch {
    return null;
  }
}

function saveLayout(id: string, layout: PersistedWindowLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${id}`, JSON.stringify(layout));
  } catch {
    // ignore quota errors
  }
}

function computeDefaultRect(opts: FloatingWindowOptions, vw: number, vh: number) {
  const topOff = opts.topOffset ?? 64;
  const botOff = opts.bottomOffset ?? 16;
  const leftOff = opts.leftOffset ?? 12;
  const rightOff = opts.rightOffset ?? 12;
  const minW = opts.minWidth ?? 260;
  const maxW = Math.min(opts.maxWidth ?? 960, Math.max(minW, vw - 24));
  const width = Math.max(minW, Math.min(maxW, opts.defaultWidth));

  const availH = Math.max(180, vh - topOff - botOff);
  const minH = opts.minHeight ?? 180;
  const maxH = Math.min(opts.maxHeight ?? availH, Math.max(minH, vh - 64));
  const height =
    opts.defaultHeight === 'fill' || opts.defaultHeight == null
      ? Math.max(minH, Math.min(maxH, availH))
      : Math.max(minH, Math.min(maxH, opts.defaultHeight));

  let left = leftOff;
  let top = topOff;
  if (opts.defaultAnchor === 'top-right') {
    left = vw - rightOff - width;
    top = topOff;
  } else if (opts.defaultAnchor === 'bottom-left') {
    left = leftOff;
    top = vh - botOff - height;
  } else if (opts.defaultAnchor === 'bottom-right') {
    left = vw - rightOff - width;
    top = vh - botOff - height;
  }

  return {
    left: Math.max(8, Math.min(vw - Math.min(width, vw - 16) - 8, left)),
    top: Math.max(52, Math.min(vh - 56, top)),
    width,
    height,
  };
}

function clampRect(
  left: number,
  top: number,
  width: number,
  height: number,
  vw: number,
  vh: number,
  minW: number,
  maxW: number,
  minH: number,
  maxH: number,
  minimized: boolean
) {
  const safeMaxW = Math.max(minW, Math.min(maxW, vw - 16));
  const safeMaxH = Math.max(minH, Math.min(maxH, vh - 64));
  const w = Math.max(minW, Math.min(safeMaxW, width));
  const h = Math.max(minH, Math.min(safeMaxH, height));
  const visibleW = minimized ? Math.min(w, 270) : w;
  const clampedLeft = Math.max(8, Math.min(vw - Math.min(visibleW, vw - 16) - 8, left));
  const clampedTop = Math.max(52, Math.min(vh - 48, top));
  return { left: clampedLeft, top: clampedTop, width: w, height: h };
}

export function useFloatingWindow(opts: FloatingWindowOptions) {
  const {
    id,
    defaultAnchor,
    defaultWidth,
    defaultHeight = 'fill',
    minWidth = 260,
    maxWidth = 920,
    minHeight = 180,
    maxHeight = 960,
    topOffset = 64,
    bottomOffset = 16,
    leftOffset = 12,
    rightOffset = 12,
    defaultMinimized = false,
    baseZIndex = 28,
    onWidthChange,
  } = opts;

  const [viewport, setViewport] = useState(getViewport);
  const [zIndex, setZIndex] = useState(baseZIndex);
  const [layout, setLayout] = useState<PersistedWindowLayout>(() => {
    const saved = loadLayout(id);
    if (saved) {
      return {
        left: typeof saved.left === 'number' && Number.isFinite(saved.left) ? saved.left : null,
        top: typeof saved.top === 'number' && Number.isFinite(saved.top) ? saved.top : null,
        width:
          typeof saved.width === 'number' && Number.isFinite(saved.width)
            ? saved.width
            : defaultWidth,
        height:
          typeof saved.height === 'number' && Number.isFinite(saved.height)
            ? saved.height
            : null,
        minimized: typeof saved.minimized === 'boolean' ? saved.minimized : defaultMinimized,
      };
    }
    return {
      left: null,
      top: null,
      width: defaultWidth,
      height: null,
      minimized: defaultMinimized,
    };
  });

  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);

  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    const onResize = () => setViewport(getViewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onGlobalReset = () => {
      setLayout({
        left: null,
        top: null,
        width: optsRef.current.defaultWidth,
        height: null,
        minimized: false,
      });
    };
    window.addEventListener(RESET_EVENT_NAME, onGlobalReset);
    return () => window.removeEventListener(RESET_EVENT_NAME, onGlobalReset);
  }, []);

  const defaultRect = useMemo(
    () =>
      computeDefaultRect(
        {
          id,
          defaultAnchor,
          defaultWidth,
          defaultHeight,
          minWidth,
          maxWidth,
          minHeight,
          maxHeight,
          topOffset,
          bottomOffset,
          leftOffset,
          rightOffset,
        },
        viewport.vw,
        viewport.vh
      ),
    [
      id,
      defaultAnchor,
      defaultWidth,
      defaultHeight,
      minWidth,
      maxWidth,
      minHeight,
      maxHeight,
      topOffset,
      bottomOffset,
      leftOffset,
      rightOffset,
      viewport.vw,
      viewport.vh,
    ]
  );

  const resolved = useMemo(() => {
    const rawW = layout.width || defaultRect.width;
    const rawH = layout.height ?? defaultRect.height;
    const rawLeft =
      layout.left !== null
        ? layout.left
        : defaultAnchor === 'top-right' || defaultAnchor === 'bottom-right'
          ? viewport.vw - rightOffset - rawW
          : defaultRect.left;
    const rawTop =
      layout.top !== null
        ? layout.top
        : defaultAnchor === 'bottom-left' || defaultAnchor === 'bottom-right'
          ? layout.minimized
            ? viewport.vh - bottomOffset - 46
            : viewport.vh - bottomOffset - rawH
          : defaultRect.top;

    return clampRect(
      rawLeft,
      rawTop,
      rawW,
      rawH,
      viewport.vw,
      viewport.vh,
      minWidth,
      maxWidth,
      minHeight,
      maxHeight,
      layout.minimized
    );
  }, [
    layout,
    defaultRect,
    defaultAnchor,
    rightOffset,
    bottomOffset,
    viewport.vw,
    viewport.vh,
    minWidth,
    maxWidth,
    minHeight,
    maxHeight,
  ]);

  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;

  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => {
    saveLayout(id, layout);
  }, [id, layout]);

  useEffect(() => {
    onWidthChange?.(layout.minimized ? 260 : resolved.width);
  }, [resolved.width, layout.minimized, onWidthChange]);

  const bringToFront = useCallback(() => {
    globalZCounter += 1;
    setZIndex(Math.min(48, Math.max(baseZIndex, globalZCounter)));
  }, [baseZIndex]);

  const setMinimized = useCallback((next: boolean) => {
    setLayout((prev) => ({ ...prev, minimized: next }));
  }, []);

  const toggleMinimized = useCallback(() => {
    bringToFront();
    setLayout((prev) => ({ ...prev, minimized: !prev.minimized }));
  }, [bringToFront]);

  const setWidth = useCallback(
    (nextWidth: number) => {
      const { vw } = getViewport();
      const clamped = Math.max(minWidth, Math.min(Math.min(maxWidth, vw - 24), Math.round(nextWidth)));
      setLayout((prev) => ({ ...prev, width: clamped }));
    },
    [minWidth, maxWidth]
  );

  const resetWindow = useCallback(() => {
    bringToFront();
    setLayout({
      left: null,
      top: null,
      width: defaultWidth,
      height: null,
      minimized: false,
    });
  }, [bringToFront, defaultWidth]);

  const startDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, select, textarea, a, [data-no-drag="true"]')) {
        return;
      }
      e.preventDefault();
      bringToFront();
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = resolvedRef.current.left;
      const startTop = resolvedRef.current.top;
      setDragging(true);

      const onMove = (ev: PointerEvent) => {
        const { vw, vh } = getViewport();
        const r = resolvedRef.current;
        const clamped = clampRect(
          startLeft + (ev.clientX - startX),
          startTop + (ev.clientY - startY),
          r.width,
          r.height,
          vw,
          vh,
          minWidth,
          maxWidth,
          minHeight,
          maxHeight,
          layoutRef.current.minimized
        );
        setLayout((prev) => ({
          ...prev,
          left: Math.round(clamped.left),
          top: Math.round(clamped.top),
        }));
      };

      const onUp = () => {
        setDragging(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [bringToFront, minWidth, maxWidth, minHeight, maxHeight]
  );

  const startResize = useCallback(
    (edge: FloatingResizeEdge, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || layoutRef.current.minimized) return;
      e.preventDefault();
      e.stopPropagation();
      bringToFront();
      const startX = e.clientX;
      const startY = e.clientY;
      const startRect = { ...resolvedRef.current };
      setResizing(true);

      const onMove = (ev: PointerEvent) => {
        const { vw, vh } = getViewport();
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const safeMaxW = Math.min(maxWidth, vw - 16);
        const safeMaxH = Math.min(maxHeight, vh - 64);

        let nextLeft = startRect.left;
        let nextTop = startRect.top;
        let nextW = startRect.width;
        let nextH = startRect.height;

        if (edge.includes('e')) {
          nextW = Math.max(minWidth, Math.min(safeMaxW, startRect.width + dx));
        }
        if (edge.includes('w')) {
          const desiredW = Math.max(minWidth, Math.min(safeMaxW, startRect.width - dx));
          nextLeft = startRect.left + (startRect.width - desiredW);
          nextW = desiredW;
        }
        if (edge.includes('s')) {
          nextH = Math.max(minHeight, Math.min(safeMaxH, startRect.height + dy));
        }
        if (edge.includes('n')) {
          const desiredH = Math.max(minHeight, Math.min(safeMaxH, startRect.height - dy));
          nextTop = startRect.top + (startRect.height - desiredH);
          nextH = desiredH;
        }

        const clamped = clampRect(
          nextLeft,
          nextTop,
          nextW,
          nextH,
          vw,
          vh,
          minWidth,
          maxWidth,
          minHeight,
          maxHeight,
          false
        );
        setLayout((prev) => ({
          ...prev,
          left: Math.round(clamped.left),
          top: Math.round(clamped.top),
          width: Math.round(clamped.width),
          height: Math.round(clamped.height),
        }));
      };

      const onUp = () => {
        setResizing(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [bringToFront, minWidth, maxWidth, minHeight, maxHeight]
  );

  const isCustomized =
    layout.left !== null ||
    layout.top !== null ||
    layout.height !== null ||
    Math.abs(layout.width - defaultWidth) > 2;

  const containerStyle: React.CSSProperties = layout.minimized
    ? {
        position: 'fixed',
        left: resolved.left,
        top: resolved.top,
        width: Math.min(resolved.width, 286),
        height: 'auto',
        zIndex,
      }
    : {
        position: 'fixed',
        left: resolved.left,
        top: resolved.top,
        width: resolved.width,
        height: layout.height !== null || defaultHeight === 'fill' ? resolved.height : undefined,
        maxHeight:
          layout.height === null && defaultHeight !== 'fill'
            ? Math.min(resolved.height, viewport.vh - resolved.top - 12)
            : undefined,
        zIndex,
      };

  return {
    rect: resolved,
    minimized: layout.minimized,
    dragging,
    resizing,
    isCustomized,
    zIndex,
    containerStyle,
    bringToFront,
    setMinimized,
    toggleMinimized,
    setWidth,
    resetWindow,
    startDrag,
    startResize,
    dragHandleProps: {
      onPointerDown: startDrag,
      onDoubleClick: (e: React.MouseEvent<HTMLElement>) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, input, select, textarea, a, [data-no-drag="true"]')) return;
        resetWindow();
      },
    },
    focusProps: {
      onPointerDown: bringToFront,
    },
  };
}
