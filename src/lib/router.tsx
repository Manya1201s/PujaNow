import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type RouterContextType = {
  path: string;
  /** `replace` swaps the current history entry (used for auth redirects so Back doesn't loop). */
  navigate: (to: string, opts?: { replace?: boolean }) => void;
};

const RouterContext = createContext<RouterContextType | null>(null);

/**
 * Pages that search engines should index use real, crawlable URLs (with a trailing slash), e.g.
 *   /pujas/ganesh-puja/   /pandit-in/noida/   /guides/
 * The build generates a static HTML file for each (scripts/prerender-seo.mjs) with its own
 * title, description and canonical link. Every other screen keeps the hash URLs (#/dashboard …),
 * so existing links, bookmarks and notifications keep working.
 */
const CRAWLABLE = [/^\/pujas\/[a-z0-9-]+$/, /^\/pandit-in\/[a-z0-9-]+$/, /^\/guides$/];

export function isCrawlable(path: string): boolean {
  const clean = path.split('?')[0].replace(/\/+$/, '');
  return CRAWLABLE.some((re) => re.test(clean));
}

/** '/pujas/x?package=1' -> '/pujas/x/?package=1' */
export function crawlableUrl(path: string): string {
  const [p, q] = path.split('?');
  return `${p.replace(/\/+$/, '')}/${q ? `?${q}` : ''}`;
}

function getCurrentPath(): string {
  const hash = window.location.hash.slice(1);
  if (hash) return hash;
  const p = window.location.pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return '/';
  // A crawlable page (or an unknown path served by the SPA fallback, which shows the 404 page).
  const params = new URLSearchParams(window.location.search);
  params.delete('code');
  const qs = params.toString();
  return `${p}${qs ? `?${qs}` : ''}`;
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(getCurrentPath());

  useEffect(() => {
    const handler = () => {
      setPath(getCurrentPath());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', handler);
    window.addEventListener('popstate', handler);
    return () => {
      window.removeEventListener('hashchange', handler);
      window.removeEventListener('popstate', handler);
    };
  }, []);

  const navigate = (to: string, opts?: { replace?: boolean }) => {
    if (to === path) return;
    const go = (url: string) => {
      if (opts?.replace) window.history.replaceState({}, '', url);
      else window.history.pushState({}, '', url);
      setPath(to);
      window.scrollTo(0, 0);
    };
    if (isCrawlable(to)) return go(crawlableUrl(to));
    // Leaving a crawlable page for a hash screen: return to the root document.
    if (window.location.pathname !== '/') return go(`/#${to}`);
    if (opts?.replace) window.location.replace(`#${to}`);
    else window.location.hash = to;
  };

  return (
    <RouterContext.Provider value={{ path, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useRouter() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used within RouterProvider');
  return ctx;
}

export function Link({
  to,
  children,
  className,
  onClick,
  style,
  ...rest
}: {
  to: string;
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  style?: React.CSSProperties;
  'aria-label'?: string;
}) {
  const { navigate } = useRouter();
  return (
    <a
      href={isCrawlable(to) ? crawlableUrl(to) : `/#${to}`}
      className={className}
      style={style}
      aria-label={rest['aria-label']}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // let the browser open a new tab
        e.preventDefault();
        navigate(to);
        onClick?.();
      }}
    >
      {children}
    </a>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i++) {
    if (patternParts[i].startsWith(':')) {
      params[patternParts[i].slice(1)] = decodeURIComponent(pathParts[i]);
    } else if (patternParts[i] !== pathParts[i]) {
      return null;
    }
  }
  return params;
}
