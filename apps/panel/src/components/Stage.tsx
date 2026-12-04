import { useEffect, useState, type ReactNode } from 'react';

const WIDTH = 1920;
const HEIGHT = 1080;

const fit = () => Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);

/**
 * The Figma frames are 1920×1080. Like the launcher, the panel draws on that canvas and scales it
 * to the window, so every measurement matches the design.
 *
 * Scaling uses CSS zoom rather than a transform: layout then happens at the real pixel size, so the
 * text caret (1px wide) is still drawn when the canvas is shrunk below 100%.
 */
export default function Stage({ children }: { children: ReactNode }) {
  const [scale, setScale] = useState(fit);

  useEffect(() => {
    const onResize = () => setScale(fit());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <div className="flex h-screen w-screen items-center justify-center overflow-hidden bg-mm-bg">
      {/* contain: layout keeps fixed-position dialogs inside the canvas. */}
      <div className="relative shrink-0 bg-mm-bg text-white" style={{ width: WIDTH, height: HEIGHT, zoom: scale, contain: 'layout' }}>
        {children}
      </div>
    </div>
  );
}
