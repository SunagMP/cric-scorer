import { useEffect, useState } from 'react';

// Tiny hash router: #/t/<tournamentId>/<section>/<id>/<sub>
const parse = () =>
  (window.location.hash.replace(/^#/, '') || '/').split('/').filter(Boolean).map(decodeURIComponent);

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onChange = () => {
      setRoute(parse());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export const go = (path) => {
  window.location.hash = path;
};
