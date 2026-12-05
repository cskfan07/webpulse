import { useEffect, useState } from 'react';
import { parseProductRoute } from './productRoute';

export function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const updateRoute = () => setHash(window.location.hash);
    window.addEventListener('hashchange', updateRoute);
    updateRoute();
    return () => window.removeEventListener('hashchange', updateRoute);
  }, []);
  return { hash, productId: parseProductRoute(hash) };
}
