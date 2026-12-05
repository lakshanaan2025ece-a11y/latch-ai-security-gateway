import { useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { AppManifest } from "../types/desktop";

interface DesktopIconProps {
  manifest: AppManifest;
  position: { x: number; y: number };
  isSelected: boolean;
  isOpen: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onMove: (x: number, y: number, commit: boolean) => void;
  onContextMenu: (x: number, y: number) => void;
}

export function DesktopIcon({
  manifest,
  position,
  isSelected,
  isOpen,
  onSelect,
  onOpen,
  onMove,
  onContextMenu,
}: DesktopIconProps) {
  const Icon = manifest.icon;
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  function handlePointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    onMove(drag.originX + dx, drag.originY + dy, false);
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.moved) {
      onMove(drag.originX + dx, drag.originY + dy, true);
    }
  }

  return (
    <button
      type="button"
      className={`desktop-icon ${isSelected ? "selected" : ""}`}
      style={{
        left: position.x,
        top: position.y,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onOpen();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect();
        onContextMenu(e.clientX, e.clientY);
      }}
      title={`${manifest.name} — Double-click to open`}
      aria-label={`Open ${manifest.name}`}
      aria-pressed={isSelected}
      data-app-id={manifest.id}
    >
      <span
        className="desktop-icon-tile"
        style={{
          color: manifest.accentColor,
          boxShadow: isSelected
            ? `0 0 0 1px ${manifest.accentColor}66, 0 10px 24px rgba(2, 6, 23, 0.55)`
            : undefined,
        }}
      >
        <Icon size={25} />
        {isOpen && <span className="desktop-icon-running-dot" aria-hidden="true" />}
      </span>
      <span className="desktop-icon-label">{manifest.name}</span>
    </button>
  );
}
