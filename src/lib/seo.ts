import { useEffect } from 'react';
import { crawlableUrl, isCrawlable } from '@/lib/router';

const DEFAULT_TITLE = 'PujaNow | Authentic Puja Booking Marketplace';
const DEFAULT_DESCRIPTION = 'PujaNow: Book verified pandits for authentic pujas and ceremonies. Explore pujas, find pandits, shop samagri, and get AI-guided spiritual guidance.';

/** The public site address used in canonical links (VITE_SITE_URL), or this origin. */
export function siteUrl(): string {
  const configured = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/+$/, '');
  return configured || window.location.origin;
}

function setMeta(attr: 'name' | 'property', key: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
  el.setAttribute('content', value);
}

/**
 * Sets the page title, description, Open Graph tags, canonical link and optional JSON-LD while a
 * page is shown, and restores the site defaults when it unmounts. The build writes the same tags
 * into static HTML for crawlers (scripts/prerender-seo.mjs).
 */
export function useDocumentMeta(meta: { title: string; description: string; path?: string; image?: string | null; jsonLd?: object | null } | null) {
  const key = meta ? JSON.stringify(meta) : '';
  useEffect(() => {
    if (!meta) return;
    const title = `${meta.title} | PujaNow`;
    document.title = title;
    setMeta('name', 'description', meta.description);
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', meta.description);
    if (meta.image) setMeta('property', 'og:image', meta.image);

    let canonical: HTMLLinkElement | null = null;
    if (meta.path && isCrawlable(meta.path)) {
      canonical = document.head.querySelector('link[rel="canonical"]') || document.createElement('link');
      canonical.rel = 'canonical';
      canonical.href = `${siteUrl()}${crawlableUrl(meta.path.split('?')[0])}`;
      document.head.appendChild(canonical);
      setMeta('property', 'og:url', canonical.href);
    }
    let ld: HTMLScriptElement | null = null;
    if (meta.jsonLd) {
      document.head.querySelectorAll('script[data-pn-ld]').forEach((s) => s.remove());
      ld = document.createElement('script');
      ld.type = 'application/ld+json';
      ld.dataset.pnLd = '1';
      ld.textContent = JSON.stringify(meta.jsonLd);
      document.head.appendChild(ld);
    }
    return () => {
      document.title = DEFAULT_TITLE;
      setMeta('name', 'description', DEFAULT_DESCRIPTION);
      setMeta('property', 'og:title', DEFAULT_TITLE);
      canonical?.remove();
      ld?.remove();
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
