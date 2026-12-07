import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** The OS's reduce-motion setting, live. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

/** site/src/surfaces/demos/use-cycle.ts: steps 0…length-1 every `interval` ms; reduced motion holds at 0. */
export function useCycle(length: number, interval: number) {
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % length), interval);
    return () => clearInterval(id);
  }, [length, interval, reduced]);
  return index;
}

/** A timed script of steps, each held for its own delay (site demos/number.tsx). */
export function useSequence<T extends { delay: number }>(steps: readonly T[]) {
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const id = setTimeout(() => setIndex((i) => (i + 1) % steps.length), steps[index]!.delay);
    return () => clearTimeout(id);
  }, [index, steps, reduced]);
  return steps[index]!;
}
