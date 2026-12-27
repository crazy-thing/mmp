import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const DELAY_MS = 300;

/** The element whose text is cut off under the pointer, if any. */
function cutOff(target: EventTarget | null): HTMLElement | null {
  for (let el = target instanceof HTMLElement ? target : null; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (style.textOverflow === 'ellipsis' || 'truncates' in el.dataset) return !el.title && el.scrollWidth > el.clientWidth + 1 ? el : null;
    if (style.webkitLineClamp !== 'none') return !el.title && el.scrollHeight > el.clientHeight + 2 ? el : null;
  }
  return null;
}

interface Tip {
  text: string;
  x: number;
  /** Bottom edge of a tip above the text, or top edge of one below it. */
  y: number;
  above: boolean;
  scale: number;
}

/**
 * Shows the full text when the pointer rests on text that was cut short. One of these covers the whole
 * app: it finds cut text by its style (`truncate`, `line-clamp-*`) or a `data-truncates` attribute.
 */
export default function TruncationTip() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let over: HTMLElement | null = null;
    let timer = 0;
    const hide = () => {
      over = null;
      clearTimeout(timer);
      setTip(null);
    };
    const onOver = (e: MouseEvent) => {
      const el = cutOff(e.target);
      if (el === over) return;
      hide();
      if (!el) return;
      over = el;
      timer = window.setTimeout(() => {
        const text = el.textContent?.trim();
        if (!text || !el.isConnected) return;
        const box = el.getBoundingClientRect();
        // Both apps scale their canvas to the window; the tip lives outside it and scales itself.
        const scale = Math.max(0.65, Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
        const half = Math.min(260 * scale, window.innerWidth / 2 - 8);
        const above = box.top > window.innerHeight / 3;
        setTip({
          text,
          x: Math.max(half + 8, Math.min(window.innerWidth - half - 8, box.left + box.width / 2)),
          y: above ? window.innerHeight - box.top + 6 * scale : box.bottom + 6 * scale,
          above,
          scale,
        });
      }, DELAY_MS);
    };
    document.addEventListener('mouseover', onOver);
    document.documentElement.addEventListener('mouseleave', hide);
    for (const type of ['mousedown', 'wheel', 'keydown', 'scroll']) document.addEventListener(type, hide, { capture: true, passive: true });
    window.addEventListener('blur', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mouseover', onOver);
      document.documentElement.removeEventListener('mouseleave', hide);
      for (const type of ['mousedown', 'wheel', 'keydown', 'scroll']) document.removeEventListener(type, hide, { capture: true });
      window.removeEventListener('blur', hide);
    };
  }, []);

  if (!tip) return null;
  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[1000] w-max -translate-x-1/2 whitespace-pre-line break-words border-2 border-[#3e3e5d] bg-[#19191e] font-medium leading-[1.3] text-white transition-opacity duration-150 starting:opacity-0"
      style={{
        left: tip.x,
        [tip.above ? 'bottom' : 'top']: tip.y,
        maxWidth: 520 * tip.scale,
        padding: `${8 * tip.scale}px ${14 * tip.scale}px`,
        borderRadius: 10 * tip.scale,
        fontSize: 18 * tip.scale,
      }}
    >
      {tip.text}
    </div>,
    document.body,
  );
}
