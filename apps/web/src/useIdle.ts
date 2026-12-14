import { useEffect, useRef } from 'react';

const ACTIVITY = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

/**
 * Calls `onIdle` once after `ms` without a touch, click or key press. Any input restarts the wait,
 * and so does a change of `resetKey` (for example the open tab, so a jump made by the app itself
 * also gets a fresh countdown).
 */
export function useIdle(ms: number, onIdle: () => void, resetKey?: unknown) {
  const callback = useRef(onIdle);
  callback.current = onIdle;

  useEffect(() => {
    let timer = setTimeout(() => callback.current(), ms);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => callback.current(), ms);
    };
    for (const type of ACTIVITY) window.addEventListener(type, reset, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const type of ACTIVITY) window.removeEventListener(type, reset);
    };
  }, [ms, resetKey]);
}
