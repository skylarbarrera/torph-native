// A small stack router for the dev screens: push, back, and Android's back button.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType } from 'react';
import { BackHandler } from 'react-native';

type Router = { route: string; depth: number; push: (r: string) => void; back: () => boolean };

const RouterContext = createContext<Router | null>(null);

export function useRouter() {
  const r = useContext(RouterContext);
  if (!r) throw new Error('useRouter outside <RouterProvider>');
  return r;
}

/** `onExit` runs when back is pressed on the first screen (the Dev menu returns to the testbench). */
export function RouterProvider({ routes, initial, onExit }: { routes: Readonly<Record<string, ComponentType>>; initial: string; onExit?: () => void }) {
  const [stack, setStack] = useState<string[]>([initial]);
  const route = stack[stack.length - 1]!;
  const push = useCallback((r: string) => setStack((s) => [...s, r]), []);
  const back = useCallback(() => {
    if (stack.length <= 1) {
      if (!onExit) return false;
      onExit();
      return true;
    }
    setStack((s) => s.slice(0, -1));
    return true;
  }, [stack.length, onExit]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back);
    return () => sub.remove();
  }, [back]);
  const depth = stack.length;
  const value = useMemo(() => ({ route, depth, push, back }), [route, depth, push, back]);
  const Screen = routes[route] ?? routes[initial]!;
  return (
    <RouterContext.Provider value={value}>
      <Screen key={route} />
    </RouterContext.Provider>
  );
}
