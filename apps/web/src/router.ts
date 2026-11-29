import { useEffect, useState } from 'react';

export type Route =
  | { name: 'aaj' }
  | { name: 'khata'; farmerId?: string }
  | { name: 'dar' }
  | { name: 'hisaab' }
  | { name: 'slip'; settlementId: string }
  | { name: 'verify' };

export function parseHash(hash: string): Route {
  const clean = hash.replace(/^#\/?/, '').trim();
  const [head, arg] = clean.split('/');
  switch (head) {
    case 'khata':
      return { name: 'khata', ...(arg ? { farmerId: decodeURIComponent(arg) } : {}) };
    case 'dar':
      return { name: 'dar' };
    case 'hisaab':
      return { name: 'hisaab' };
    case 'slip':
      if (arg) return { name: 'slip', settlementId: decodeURIComponent(arg) };
      return { name: 'aaj' };
    case 'verify':
      return { name: 'verify' };
    case 'aaj':
    default:
      return { name: 'aaj' };
  }
}

export function routeToHash(route: Route): string {
  switch (route.name) {
    case 'aaj':
      return '#/aaj';
    case 'khata':
      return route.farmerId ? `#/khata/${encodeURIComponent(route.farmerId)}` : '#/khata';
    case 'dar':
      return '#/dar';
    case 'hisaab':
      return '#/hisaab';
    case 'slip':
      return `#/slip/${encodeURIComponent(route.settlementId)}`;
    case 'verify':
      return '#/verify';
  }
}

export function navigate(route: Route): void {
  window.location.hash = routeToHash(route);
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}
