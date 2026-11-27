// Runs after `vite build`. Writes a static HTML file for each crawlable page so search engines get
// a unique title, description, canonical URL, structured data and readable content without JavaScript:
//   dist/guides/index.html, dist/pandit-in/<city>/index.html, dist/pujas/<slug>/index.html
// plus dist/404.html (SPA fallback), robots.txt and, when VITE_SITE_URL is set, sitemap.xml.
// Puja pages use the public, anon-key REST API (the same data any visitor can read). If the
// database can't be reached the build still succeeds; those pages then render client-side only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

function readEnv() {
  const env = {};
  for (const f of ['.env', '.env.production', '.env.local', '.env.production.local']) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return { ...env, ...process.env };
}

const env = readEnv();
const SITE = (env.VITE_SITE_URL || '').replace(/\/+$/, '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cities = JSON.parse(fs.readFileSync(path.join(root, 'src/content/local-cities.json'), 'utf8'));

async function fetchPujas() {
  if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) return [];
  const base = `${env.VITE_SUPABASE_URL}/rest/v1/pujas?is_active=eq.true&order=popularity.desc&select=`;
  const headers = { apikey: env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}` };
  const cols = ['slug,name,short_description,description,image_url,duration_mins,samagri_items,significance,ritual_steps,faqs',
                'slug,name,short_description,description,image_url,duration_mins,samagri_items'];
  for (const c of cols) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      const r = await fetch(base + c, { headers, signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) return await r.json();
    } catch { /* try the next column set, then give up */ }
  }
  console.warn('[prerender-seo] Could not read pujas from Supabase; puja pages will render client-side only.');
  return [];
}

function page(template, { route, title, description, image, jsonLd, body }) {
  const full = `${title} | PujaNow`;
  const url = SITE ? `${SITE}${route}` : '';
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(full)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(description)}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(full)}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(description)}$2`);
  if (image) html = html.replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${esc(image)}$2`);
  const head = [
    url && `<link rel="canonical" href="${esc(url)}" />`,
    url && `<meta property="og:url" content="${esc(url)}" />`,
    jsonLd && `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
  ].filter(Boolean).join('\n    ');
  html = html.replace('</head>', `    ${head}\n  </head>`);
  // Readable content for crawlers; React replaces it when the app starts.
  return html.replace('<div id="root"></div>', `<div id="root"><main class="section" style="padding:6rem 1rem 2rem;max-width:56rem;margin:auto">${body}</main></div>`);
}

function write(route, html) {
  const dir = path.join(dist, ...route.split('/').filter(Boolean));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

const faqLd = (items) => ({ '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) });

const template = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const pujas = await fetchPujas();
const routes = ['/'];

// Knowledge Centre
write('/guides/', page(template, {
  route: '/guides/',
  title: 'Puja Guides and FAQs',
  description: 'Step-by-step guides to Hindu pujas, with significance, ritual procedure, samagri lists and answers to common questions about booking a pandit.',
  body: `<h1>Puja guides and FAQs</h1><p>Guides to the meaning, steps and samagri of each puja, and answers about booking a pandit with PujaNow.</p>
<ul>${pujas.map((p) => `<li><a href="/pujas/${esc(p.slug)}/">${esc(p.name)}</a>: ${esc(p.short_description || '')}</li>`).join('')}</ul>
<h2>Pandits near you</h2><ul>${cities.map((c) => `<li><a href="/pandit-in/${c.slug}/">Pandit in ${esc(c.display)}</a></li>`).join('')}</ul>`,
}));
routes.push('/guides/');

// Local pages
for (const c of cities) {
  const route = `/pandit-in/${c.slug}/`;
  write(route, page(template, {
    route, title: c.title, description: c.description,
    jsonLd: { '@context': 'https://schema.org', '@type': 'Service', name: `Pandit booking in ${c.display}`, serviceType: 'Hindu puja ceremonies at home', areaServed: { '@type': 'City', name: c.cityName }, provider: { '@type': 'Organization', name: 'PujaNow' } },
    body: `<h1>${esc(c.title)}</h1><p>${esc(c.intro)}</p><h2>Planning a puja in ${esc(c.display)}</h2><ul>${c.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<p><a href="/guides/">Puja guides and FAQs</a></p><p>Nearby: ${c.nearby.map((s) => { const n = cities.find((x) => x.slug === s); return n ? `<a href="/pandit-in/${s}/">Pandit in ${esc(n.display)}</a>` : ''; }).join(' · ')}</p>`,
  }));
  routes.push(route);
}

// Puja guide pages
for (const p of pujas) {
  const route = `/pujas/${p.slug}/`;
  const steps = Array.isArray(p.ritual_steps) ? p.ritual_steps : [];
  const faqs = Array.isArray(p.faqs) ? p.faqs : [];
  const graph = [{ '@type': 'Service', name: p.name, description: p.description, provider: { '@type': 'Organization', name: 'PujaNow' } }];
  if (steps.length) graph.push({ '@type': 'HowTo', name: `How ${p.name} is performed`, step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.title, text: s.description })) });
  if (faqs.length) graph.push(faqLd(faqs));
  write(route, page(template, {
    route,
    title: `${p.name}: Meaning, Ritual Steps, Samagri and Cost`,
    description: String(p.short_description || p.description).slice(0, 155),
    image: p.image_url,
    jsonLd: { '@context': 'https://schema.org', '@graph': graph },
    body: `<h1>${esc(p.name)}</h1><p>${esc(p.description)}</p>${p.significance ? `<p>${esc(p.significance)}</p>` : ''}
${steps.length ? `<h2>Ritual steps</h2><ol>${steps.map((s) => `<li><strong>${esc(s.title)}</strong>: ${esc(s.description)}</li>`).join('')}</ol>` : ''}
${(p.samagri_items || []).length ? `<h2>Samagri</h2><ul>${p.samagri_items.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
${faqs.length ? `<h2>FAQs</h2>${faqs.map((f) => `<h3>${esc(f.question)}</h3><p>${esc(f.answer)}</p>`).join('')}` : ''}
<p><a href="/#/booking?puja=${esc(p.slug)}">Book ${esc(p.name)}</a> · <a href="/guides/">More puja guides</a></p>`,
  }));
  routes.push(route);
}

// SPA fallback for hosts that serve 404.html for unknown paths.
fs.writeFileSync(path.join(dist, '404.html'), template);

fs.writeFileSync(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n${SITE ? `Sitemap: ${SITE}/sitemap.xml\n` : ''}`);
if (SITE) {
  const today = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes.map((r) => `  <url><loc>${SITE}${r}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`);
} else {
  console.warn('[prerender-seo] VITE_SITE_URL is not set: canonical links and sitemap.xml were skipped. Set it to your public address, e.g. https://www.pujanow.in');
}
console.log(`[prerender-seo] wrote ${routes.length - 1} crawlable pages (${pujas.length} puja guides, ${cities.length} city pages, knowledge centre).`);
