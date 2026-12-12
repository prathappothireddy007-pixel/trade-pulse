import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export function useSpotlight() {
  const rafRef = useRef<number | null>(null);
  const reduced = useReducedMotion();

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (reduced || e.pointerType !== 'mouse' || window.innerWidth < 768) return;
      const el = e.currentTarget;
      const clientX = e.clientX;
      const clientY = e.clientY;
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${clientX - rect.left}px`);
        el.style.setProperty('--my', `${clientY - rect.top}px`);
      });
    },
    [reduced]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return { onPointerMove };
}

export function useTilt(maxDeg = 4) {
  const rafRef = useRef<number | null>(null);
  const reduced = useReducedMotion();
  const [style, setStyle] = useState<React.CSSProperties>({});

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (reduced || e.pointerType !== 'mouse' || window.innerWidth < 768) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const py = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const rx = (-py * maxDeg * 2).toFixed(2);
        const ry = (px * maxDeg * 2).toFixed(2);
        setStyle({
          transform: `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg)`,
          willChange: 'transform',
        });
      });
    },
    [maxDeg, reduced]
  );

  const onPointerLeave = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setStyle({});
  }, []);

  return { style, onPointerMove, onPointerLeave };
}

export function useCountUp(target: number, durationMs = 600): number {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    if (!Number.isFinite(target)) {
      setDisplay(0);
      prevRef.current = 0;
      return;
    }
    if (reduced || document.hidden || Math.abs(target - prevRef.current) < 0.001) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }
    const startVal = prevRef.current;
    const diff = target - startVal;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + diff * eased);
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs, reduced]);

  return display;
}

export function useFlashOnChange(value: number | null | undefined): string {
  const prevRef = useRef<number | null | undefined>(value);
  const [flashClass, setFlashClass] = useState('');

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = value;
    if (prev == null || value == null || prev === value) return;
    setFlashClass(value > prev ? 'tp-flash-bull' : 'tp-flash-bear');
    const timer = window.setTimeout(() => setFlashClass(''), 700);
    return () => clearTimeout(timer);
  }, [value]);

  return flashClass;
}

export function useDebounce<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
