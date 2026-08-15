import { useEffect, useRef, useState } from 'react';

/**
 * Keeps a seconds counter moving between server updates.
 *
 * Each new `seconds` value re-bases the counter against the wall clock, so the
 * display tracks the stream rather than drifting away from it, but never looks
 * frozen while waiting for the next payload.  Passing null stops the tick.
 */
export function useTickingSeconds(seconds: number | null | undefined): number {
  const [display, setDisplay] = useState(seconds ?? 0);
  const baseSecondsRef = useRef(seconds ?? 0);
  const baseWallRef = useRef(Date.now());
  const running = seconds != null;

  useEffect(() => {
    if (seconds == null) return;
    baseSecondsRef.current = seconds;
    baseWallRef.current = Date.now();
    setDisplay(seconds);
  }, [seconds]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const drift = (Date.now() - baseWallRef.current) / 1000;
      setDisplay(baseSecondsRef.current + drift);
    }, 500);
    return () => clearInterval(id);
  }, [running]);

  return running ? display : 0;
}
