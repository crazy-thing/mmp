import { Pipette } from 'lucide-react';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { TextInput } from './ui';

/** Hue in degrees, saturation and brightness from 0 to 1. */
interface Hsv {
  h: number;
  s: number;
  v: number;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

function toHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  const h = d === 0 ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: v === 0 ? 0 : d / v, v };
}

function toHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

/** Accepts "#1eb298", "1eb298" and the short "#1b9". */
function parseHex(text: string): string | null {
  const digits = text.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`;
  return /^[0-9a-f]{3}$/.test(digits) ? `#${[...digits].map((c) => c + c).join('')}` : null;
}

/** Browsers that can pick a colour from anywhere on screen. Only on https and localhost. */
const EyeDropper = (window as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;

const WHEEL = 224;

/** Colour wheel: hue around, saturation outwards, brightness on the slider below. */
export default function ColorPicker({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  // Kept as HSV, because grey has no hue and black no saturation: going through hex would lose them mid-drag.
  const [hsv, setHsv] = useState(() => toHsv(value));
  /** What's being typed, until it's a whole colour. */
  const [draft, setDraft] = useState<string | null>(null);

  const pick = (next: Hsv) => {
    setHsv(next);
    setDraft(null);
    onChange(toHex(next));
  };
  const pickHex = (hex: string) => {
    setHsv(toHsv(hex));
    onChange(hex);
  };

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width - 0.5;
    const y = (e.clientY - box.top) / box.height - 0.5;
    pick({
      h: ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360,
      s: clamp(Math.hypot(x, y) * 2),
      // From black every point on the wheel would still be black.
      v: hsv.v < 0.05 ? 1 : hsv.v,
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const turn = { ArrowLeft: -3, ArrowRight: 3 }[e.key];
    const reach = { ArrowUp: 0.03, ArrowDown: -0.03 }[e.key];
    if (turn === undefined && reach === undefined) return;
    e.preventDefault();
    pick({ ...hsv, h: (hsv.h + (turn ?? 0) + 360) % 360, s: clamp(hsv.s + (reach ?? 0)) });
  };

  const angle = (hsv.h * Math.PI) / 180;
  const marker = { left: `${50 + Math.sin(angle) * hsv.s * 50}%`, top: `${50 - Math.cos(angle) * hsv.s * 50}%`, backgroundColor: toHex(hsv) };

  return (
    <div className="w-[272px] rounded-[25px] border-2 border-mm-frame bg-mm-surface p-[22px] shadow-[0_0_30px_rgba(0,0,0,0.6)]" role="group" aria-label={label}>
      <p className="mb-[16px] text-center text-[20px] font-semibold leading-none">{label}</p>

      <div
        role="slider"
        tabIndex={0}
        aria-label={`${label} wheel`}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        aria-valuetext={toHex(hsv)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        onKeyDown={onKeyDown}
        className="relative cursor-crosshair touch-none rounded-full outline-offset-4 focus-visible:outline-2 focus-visible:outline-mm-accent"
        style={{
          width: WHEEL,
          height: WHEEL,
          background:
            'radial-gradient(closest-side, #fff, transparent), conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
        }}
      >
        <span
          className="pointer-events-none absolute size-[24px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_5px_rgba(0,0,0,0.7)]"
          style={marker}
        />
      </div>

      <input
        type="range"
        min={0}
        max={100}
        aria-label={`${label} brightness`}
        value={Math.round(hsv.v * 100)}
        onChange={(e) => pick({ ...hsv, v: Number(e.target.value) / 100 })}
        className="mt-[20px] block h-[14px] w-full cursor-pointer appearance-none rounded-full outline-offset-4 focus-visible:outline-2 focus-visible:outline-mm-accent [&::-moz-range-thumb]:size-[18px] [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-transparent [&::-webkit-slider-thumb]:size-[24px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-[0_0_5px_rgba(0,0,0,0.7)]"
        style={{ background: `linear-gradient(to right, #000, ${toHex({ ...hsv, v: 1 })})` }}
      />

      <div className="mt-[20px] flex items-center gap-[9px]">
        <TextInput
          aria-label={`${label} hex code`}
          value={draft ?? toHex(hsv).toUpperCase()}
          maxLength={7}
          spellCheck={false}
          className="min-w-0 flex-1 text-center uppercase"
          onChange={(e) => {
            setDraft(e.target.value);
            // Short codes wait for Enter or leaving the field, or "#1eb" would jump in while typing "#1eb298".
            const hex = parseHex(e.target.value);
            if (hex && e.target.value.replace('#', '').trim().length === 6) pickHex(hex);
          }}
          onBlur={() => {
            const hex = draft === null ? null : parseHex(draft);
            if (hex) pickHex(hex);
            setDraft(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        {EyeDropper && (
          <button
            type="button"
            aria-label="Pick a color from the screen"
            title="Pick a color from the screen"
            onClick={() => {
              setDraft(null);
              // Rejects when someone presses Escape instead of picking.
              new EyeDropper().open().then(({ sRGBHex }) => pickHex(parseHex(sRGBHex) ?? toHex(hsv)), () => {});
            }}
            className="flex size-[37px] shrink-0 items-center justify-center rounded-[10px] bg-mm-chip hover:brightness-125"
          >
            <Pipette size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
