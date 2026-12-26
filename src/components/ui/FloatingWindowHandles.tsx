import React from 'react';
import type { FloatingResizeEdge } from '../../hooks/useFloatingWindow';

interface FloatingWindowHandlesProps {
  onResizeStart: (edge: FloatingResizeEdge, e: React.PointerEvent<HTMLElement>) => void;
  disabled?: boolean;
}

/**
 * Lightweight, zero-bloat multi-edge + corner resize handles for any floating studio panel.
 */
export const FloatingWindowHandles: React.FC<FloatingWindowHandlesProps> = ({
  onResizeStart,
  disabled = false,
}) => {
  if (disabled) return null;

  return (
    <>
      {/* Left edge */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel left"
        onPointerDown={(e) => onResizeStart('w', e)}
        className="group absolute top-3 bottom-3 left-0 z-20 w-1.5 cursor-ew-resize"
      >
        <div className="mx-auto h-full w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-[#8c7042]/55 dark:group-hover:bg-[#c9b07d]/60" />
      </div>

      {/* Right edge */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel right"
        onPointerDown={(e) => onResizeStart('e', e)}
        className="group absolute top-3 bottom-3 right-0 z-20 w-1.5 cursor-ew-resize"
      >
        <div className="mx-auto h-full w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-[#8c7042]/55 dark:group-hover:bg-[#c9b07d]/60" />
      </div>

      {/* Bottom edge */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize panel bottom"
        onPointerDown={(e) => onResizeStart('s', e)}
        className="group absolute right-4 bottom-0 left-4 z-20 h-1.5 cursor-ns-resize"
      >
        <div className="my-auto h-0.5 w-full rounded-full bg-transparent transition-colors group-hover:bg-[#8c7042]/55 dark:group-hover:bg-[#c9b07d]/60" />
      </div>

      {/* Bottom-left corner */}
      <div
        role="separator"
        aria-label="Resize panel bottom-left corner"
        onPointerDown={(e) => onResizeStart('sw', e)}
        className="absolute bottom-0 left-0 z-30 h-3.5 w-3.5 cursor-nesw-resize"
      />

      {/* Bottom-right corner with subtle tactile diagonal grip */}
      <div
        role="separator"
        aria-label="Resize panel bottom-right corner"
        onPointerDown={(e) => onResizeStart('se', e)}
        title="Drag to resize panel"
        className="group absolute right-0 bottom-0 z-30 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-0.5"
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          className="text-[#7b7f82]/55 transition-colors group-hover:text-[#8c7042] dark:text-slate-400/50 dark:group-hover:text-[#c9b07d]"
        >
          <path
            d="M9 3L3 9M9 6.5L6.5 9"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </>
  );
};
