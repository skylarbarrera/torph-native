import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType } from 'react';
import { BackHandler } from 'react-native';

/**
 * The app's pages, one entry each. A new page is a screen file plus a line here;
 * links, the back stack and Android's back button come with it. Local-only screens
 * (src/local.ts) join by name at runtime.
 */
export type RouteName =
  | 'gallery'
  | 'home'
  | 'examples'
  | 'plugins'
  | 'docs'
  | 'showcase'
  | 'testbench'
  | 'parity'
  | 'lab'
  | 'labApi'
  | 'balance'
  | 'balanceTour'
  | 'benchCountup';

type Router = { route: string; depth: number; push: (r: RouteName) => void; back: () => boolean };

const RouterContext = createContext<Router | null>(null);

export function useRouter() {
  const r = useContext(RouterContext);
  if (!r) throw new Error('useRouter outside <RouterProvider>');
  return r;
}

export function RouterProvider({ routes, initial = 'gallery' }: { routes: Readonly<Record<string, ComponentType>>; initial?: string }) {
  const [stack, setStack] = useState<string[]>([initial]);
  const route = stack[stack.length - 1]!;
  // A page already on the stack is gone back to, so the header's links never pile up.
  const push = useCallback((r: RouteName) => setStack((s) => (s.includes(r) ? s.slice(0, s.indexOf(r) + 1) : [...s, r])), []);
  const back = useCallback(() => {
    if (stack.length <= 1) return false;
    setStack((s) => s.slice(0, -1));
    return true;
  }, [stack.length]);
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
