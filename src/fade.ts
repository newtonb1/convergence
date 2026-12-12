import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";

/** How far the background fade reaches past the text it sits behind. */
export const FADE_PX = 24;

/**
 * The background fade behind the hover card and the autocomplete: a layer painted --bg, fully opaque over
 * the text box (w x h) and fading to transparent about FADE_PX beyond it, as an ellipse through the box's
 * corners. Positions are relative to the box's top-left. With clipX the layer is cut to the box's width,
 * for a list that already spans its column.
 */
export function fadeLayer(w: number, h: number, clipX = false): CSSProperties {
  const a0 = (w / 2) * Math.SQRT2;
  const b0 = (h / 2) * Math.SQRT2;
  const a1 = a0 + FADE_PX;
  const b1 = b0 + FADE_PX;
  const stop = Math.max(a0 / a1, b0 / b1) * 100;
  const background = `radial-gradient(ellipse ${a1}px ${b1}px at 50% 50%, var(--bg) ${stop.toFixed(1)}%, transparent 100%)`;
  return clipX
    ? { position: "absolute", left: 0, width: w, top: h / 2 - b1, height: 2 * b1, background }
    : { position: "absolute", left: w / 2 - a1, width: 2 * a1, top: h / 2 - b1, height: 2 * b1, background };
}

/** Border-box size of an element, kept up to date. */
export function useSize(ref: RefObject<HTMLElement>, deps: unknown[] = []): { w: number; h: number } | null {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      setSize(null);
      return;
    }
    const read = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return size;
}
