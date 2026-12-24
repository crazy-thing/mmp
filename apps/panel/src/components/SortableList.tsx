import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

const SETTLE_MS = 180;
/** How far the mouse moves before a press becomes a drag, so ordinary clicks still work. */
const DRAG_THRESHOLD = 6;
/** Distance from the scroll area's edge, in canvas pixels, where dragging starts to scroll it. */
const EDGE = 70;

interface Drag {
  id: string;
  from: number;
  to: number;
  /** How far the item has moved, in canvas pixels. */
  offset: number;
  settling: boolean;
}

/**
 * A column of same-height items that can be dragged up and down with the mouse. The others slide out
 * of the way, and the new order is reported once the item lands. Touch keeps scrolling the list.
 */
export default function SortableList({
  items,
  itemHeight,
  gap,
  disabled,
  onReorder,
}: {
  items: { id: string; node: ReactNode }[];
  itemHeight: number;
  gap: number;
  disabled: boolean;
  onReorder: (ids: string[]) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  const latest = useRef({ items, onReorder });
  latest.current = { items, onReorder };
  const pitch = itemHeight + gap;

  useEffect(() => () => cleanup.current?.(), []);

  const start = (event: ReactPointerEvent<HTMLElement>, id: string, from: number) => {
    suppressClick.current = false;
    if (disabled || drag || event.button !== 0 || event.pointerType === 'touch' || (event.target as Element).closest('button')) return;
    const list = listRef.current;
    const scroller = list?.closest<HTMLElement>('aside');
    if (!list || !scroller) return;

    // The canvas is scaled to the window, so mouse distances are converted to its own pixels.
    const scale = event.currentTarget.getBoundingClientRect().height / itemHeight;
    const startY = event.clientY;
    const startTop = list.getBoundingClientRect().top;
    const last = items.length - 1;
    let pointerY = startY;
    let current: Drag | null = null;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      const moved = (pointerY - startY + startTop - list.getBoundingClientRect().top) / scale;
      const offset = Math.min((last - from) * pitch, Math.max(-from * pitch, moved));
      const next = { id, from, to: Math.round(from + offset / pitch), offset, settling: false };
      if (current && current.offset === next.offset) return;
      current = next;
      setDrag(next);
    };

    const autoScroll = () => {
      const box = scroller.getBoundingClientRect();
      const above = box.top + EDGE * scale - pointerY;
      const below = pointerY - (box.bottom - EDGE * scale);
      const push = above > 0 ? -above : below > 0 ? below : 0;
      if (push !== 0) {
        scroller.scrollTop += Math.sign(push) * Math.min(14, 2 + Math.abs(push) / 6);
        update();
      }
      frame = requestAnimationFrame(autoScroll);
    };

    const stop = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      cleanup.current = null;
    };

    /** Slides the item into its slot, then swaps the real order in underneath it. */
    const settle = (to: number) => {
      stop();
      setDrag({ id, from, to, offset: (to - from) * pitch, settling: true });
      timer = setTimeout(() => {
        cleanup.current = null;
        setDrag(null);
        if (to === from) return;
        const ids = latest.current.items.map((item) => item.id).filter((other) => other !== id);
        ids.splice(to, 0, id);
        latest.current.onReorder(ids);
      }, SETTLE_MS);
      cleanup.current = () => clearTimeout(timer);
    };

    const onMove = (e: PointerEvent) => {
      pointerY = e.clientY;
      if (!current) {
        if (Math.abs(pointerY - startY) < DRAG_THRESHOLD) return;
        suppressClick.current = true;
        frame = requestAnimationFrame(autoScroll);
      }
      update();
    };
    const onUp = () => (current ? settle(current.to) : stop());
    const onCancel = () => (current ? settle(from) : stop());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    cleanup.current = stop;
  };

  const shiftFor = (id: string, index: number): number => {
    if (!drag) return 0;
    if (id === drag.id) return drag.offset;
    if (index > drag.from && index <= drag.to) return -pitch;
    if (index < drag.from && index >= drag.to) return pitch;
    return 0;
  };

  return (
    <div ref={listRef} className="flex shrink-0 select-none flex-col" style={{ gap }}>
      {items.map(({ id, node }, index) => {
        const held = drag?.id === id;
        const shift = shiftFor(id, index);
        return (
          <div
            key={id}
            className={`shrink-0 rounded-[25px] ${held ? 'relative z-10 shadow-[0_0_30px_rgba(0,0,0,0.6)]' : ''} ${drag ? '[&_*]:!cursor-grabbing' : ''}`}
            style={{
              height: itemHeight,
              transform: shift ? `translateY(${shift}px)` : undefined,
              transition: drag && (!held || drag.settling) ? `transform ${SETTLE_MS}ms ease` : undefined,
            }}
            onPointerDown={(e) => start(e, id, index)}
            onDragStart={(e) => e.preventDefault()}
            onClickCapture={(e) => {
              if (!suppressClick.current) return;
              suppressClick.current = false;
              e.stopPropagation();
            }}
          >
            {node}
          </div>
        );
      })}
    </div>
  );
}
