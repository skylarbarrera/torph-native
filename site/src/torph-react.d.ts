// Type shim for the aliased torph/react source (see vite.config.ts).
import type { ComponentType, ReactNode } from "react";
export declare const TextMorph: ComponentType<{
  children: ReactNode;
  locale?: string;
  decimals?: number;
  cursorIndex?: number;
  duration?: number;
  ease?: unknown;
  debug?: boolean;
  plugins?: unknown[];
  className?: string;
  onAnimationStart?: () => void;
  onAnimationComplete?: () => void;
}>;
