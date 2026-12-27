import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server.js';
import { marketingRoutes, marketingMetadata, guides, productPages } from '../src/lib/marketingContent.js';
import { SITE_GTAG_SNIPPET } from '../src/lib/siteGtagSnippet.js';

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

/**
 * GA4, on every /website/* page. Deliberately NOT gated behind `origin`
 * the way canonical/schema/robots are: those must stay production-only
 * because indexing a staging copy is a real SEO cost, but a few staging
 * test hits in a brand-new GA4 property are not the same kind of harm,
 * and gating this the same way would make it impossible to verify via
 * DebugView/Realtime before this ever reaches production.
 *
 * No existing cookie-consent banner runs on this site today (checked
 * before adding this), so there is nothing here for this script to
 * violate. The one honest caveat: marketingEvents.js's own comment says
 * "a future collector should subscribe only after its consent
 * requirements have been met" — this is that future collector, and it
 * does not wait for anything. Flagged, not silently decided.
 */
const GA4_SNIPPET = `<script>(function(){var started=false;function start(){if(started||window.__crGtag)return;started=true;window.__crGtag=true;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id=G-6Q6XS6C8B0';document.head.appendChild(s);window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','G-6Q6XS6C8B0');}function afterLcp(){if(started)return;if(typeof requestIdleCallback==='function')requestIdleCallback(start,{timeout:1800});else setTimeout(start,1);}try{var po=new PerformanceObserver(function(list){if(list.getEntries().length){try{po.disconnect();}catch(e){}afterLcp();}});po.observe({type:'largest-contentful-paint',buffered:true});}catch(e){}setTimeout(afterLcp,2200);})();</script>`;

// The SPA shell gets SITE_GTAG_SNIPPET during the same build, via
// transformIndexHtml below. Prerender copies dist/index.html, so every
// /website page inherits that script. The snippet bails out when this
// head tag is already present, and it must not contain the contiguous
// gtag URL or each marketing page would show two of them. The config
// call in GA4_SNIPPET stays exactly as it is.

export async function writeMarketingDiscoveryFiles(output, origin, root) {
  await fs.writeFile(path.join(output, 'robots.txt'), origin
    ? `User-agent: *\nAllow: /\nContent-Signal: search=yes, ai-input=yes, ai-train=no\n\nSitemap: ${origin}/website/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n');
  // llms.txt is production-only, same origin switch as robots.txt.
  // It must not live in public/: that directory is copied into every
  // preview build, and a crawlable agent brief on a Disallow host
  // would advertise pages the rest of the SEO switch is hiding.
  if (origin) {
    const llms = await fs.readFile(path.resolve(root, 'scripts/llms.txt.source'));
    await fs.writeFile(path.join(output, 'llms.txt'), llms);
  }
}

/**
 * Inline boot script for prerendered marketing pages.
 *
 * The SPA bundle is deferred until LCP, a pointer, or a key. Until React
 * hydrates, a native submit would reload the page. The homepage plate form
 * already survives that window; the test-reminder validity form has to as
 * well, without putting the plate on the URL.
 */
export function buildMarketingDeferSpaLoader(entrySrc, preloads = []) {
  return `(function(){var started=false;function load(){if(started)return;started=true;${preloads.map(href => `var p=document.createElement('link');p.rel='modulepreload';p.href=${JSON.stringify(href)};p.crossOrigin='';document.head.appendChild(p);`).join('')}var s=document.createElement('script');s.type='module';s.crossOrigin='';s.src=${JSON.stringify(entrySrc)};document.body.appendChild(s);}function afterLcp(){if(started)return;if(typeof requestIdleCallback==='function')requestIdleCallback(load,{timeout:1200});else setTimeout(load,1);}try{var po=new PerformanceObserver(function(list){if(list.getEntries().length){try{po.disconnect();}catch(e){}afterLcp();}});po.observe({type:'largest-contentful-paint',buffered:true});}catch(e){}setTimeout(afterLcp,2500);['pointerdown','keydown'].forEach(function(ev){window.addEventListener(ev,load,{once:true,capture:true});});document.addEventListener('click',function(ev){var t=ev.target;if(!t||!t.closest)return;var btn=t.closest('.cm-menu-toggle');if(btn){var nav=document.getElementById('cm-navigation');if(nav){var open=!nav.classList.contains('is-open');nav.classList.toggle('is-open',open);btn.setAttribute('aria-expanded',open?'true':'false');}}});document.addEventListener('input',function(ev){var t=ev.target;if(!t||t.id!=='cm-test-plate')return;window.__crTestCheckDraft=String(t.value||'');},true);document.addEventListener('submit',function(ev){var form=ev.target;if(!form||!form.classList)return;if(window.__crMarketingHydrated)return;if(form.classList.contains('cm-check-form')){ev.preventDefault();load();var input=form.querySelector('#cm-plate');var plate=String(input&&input.value||'').replace(/[^0-9]/g,'');if(plate.length<4||plate.length>8)return;try{sessionStorage.setItem('vehicle_quick_check_prefill_plate',plate);}catch(e){}location.assign('/website/vehicle-check');return;}if(!form.classList.contains('cm-test-check-form'))return;ev.preventDefault();load();var testInput=form.querySelector('#cm-test-plate');window.__crTestCheckDraft=String(testInput&&testInput.value||'');window.__crTestCheckPending=true;},true);})();`;
}

function deferMarketingSpa(html) {
  const entry = html.match(/<script type="module"[^>]*src="(\/assets\/index-[^"]+\.js)"[^>]*><\/script>/);
  if (!entry) throw new Error('Marketing HTML is missing the SPA entry script');
  const preloads = [...html.matchAll(/<link rel="modulepreload"[^>]*href="(\/assets\/[^"]+)"[^>]*>/g)].map(match => match[1]);
  let next = html
    .replace(/<script type="module"[^>]*src="\/assets\/index-[^"]+\.js"[^>]*><\/script>/, '')
    .replace(/<link rel="modulepreload"[^>]*>/g, '');
  const loader = `<script data-cr-defer-spa>${buildMarketingDeferSpaLoader(entry[1], preloads)}</script>`;
  if (!next.includes('</body>')) throw new Error('Marketing HTML has no </body> for the deferred SPA loader');
  return next.replace('</body>', `${loader}\n</body>`);
}

export function marketingPrerender() {
  let config;
  return {
    name: 'carreminder-marketing-html',
    apply: 'build',
    transformIndexHtml(html) {
      if (html.includes('__crStoreClicks')) return html;
      if (!html.includes('</body>')) throw new Error('index.html has no </body> for the site gtag snippet');
      return html.replace('</body>', `<script>${SITE_GTAG_SNIPPET}</script>\n</body>`);
    },
    configResolved(value) { config = value; },
    async closeBundle() {
      const output = path.resolve(config.root, config.build.outDir);
      const template = (await fs.readFile(path.join(output, 'index.html'), 'utf8')).replaceAll('="./', '="/');
      const assets = await fs.readdir(path.join(output, 'assets'));
      const marketingCss = assets.filter(name => /^Marketing-.*\.css$/.test(name));
      if (!marketingCss.length) throw new Error('Marketing stylesheet was not emitted');
      const origin = config.env.VITE_MARKETING_SITE_ORIGIN?.replace(/\/$/, '');
      if (origin && !/^https:\/\/[^/]+$/.test(origin)) throw new Error('VITE_MARKETING_SITE_ORIGIN must be an HTTPS origin without a path');
      const server = await createServer({
        configFile: false, root: config.root, plugins: [react()],
        cacheDir: path.resolve(config.root, 'node_modules/.vite-marketing-ssr'),
        resolve: { alias: { '@': path.resolve(config.root, 'src') }, dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom'] },
        optimizeDeps: { noDiscovery: true, include: [] },
        server: { middlewareMode: true, watch: null }, appType: 'custom',
      });
      try {
        const { default: Marketing } = await server.ssrLoadModule('/src/pages/Marketing.jsx');
        for (const route of marketingRoutes) {
          const meta = marketingMetadata(route);
          // Never render a lookup or cached report at build time.
          // Guide pages SSR through Marketing.jsx, including an optional
          // visible FAQ block and FAQPage JSON-LD when the guide has `faq`.
          // Guides without `faq` stay unchanged: no extra section, no FAQPage.
          const markup = route === '/website/vehicle-check'
            ? '<main dir="rtl"><h1>בדיקת רכב לפי מספר רישוי</h1><p>הקלידו מספר רישוי באתר כדי לראות את הנתונים הזמינים ולהוריד מסמך.</p><a href="/website#check">לטופס בדיקת הרכב</a></main>'
            : renderToString(React.createElement(StaticRouter, { location: route }, React.createElement(Marketing)));
          let html = template.replace(/<div id="root">[\s\S]*?(?=\s*<style>\s*@keyframes cr-boot-spin)/, `<div id="root">${markup}</div>`);
          if (!html.includes(markup)) throw new Error('Cannot locate the application root for marketing HTML');
          html = html.replace(/<title>.*?<\/title>/, `<title>${escape(meta.title)}</title>`)
            .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${escape(meta.description)}" />`)
            .replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />');
          const canonical = origin ? `<link rel="canonical" href="${escape(origin + route)}" />` : '';
          /**
           * Social preview tags.
           *
           * Until now every one of these pages shipped og:title and
           * og:description with NO og:image, so a link shared to WhatsApp,
           * Facebook or LinkedIn rendered as a bare URL with no picture. That
           * does not affect ranking at all; it affects whether anyone clicks,
           * and for this product WhatsApp is the organic channel that matters.
           *
           * Gated on `origin` for the same reason canonical is: these URLs
           * have to be absolute, and a preview deploy has no honest origin to
           * build them from.
           *
           * Purpose-built 1200x630 covers, not a cropped hero: both carry the
           * wordmark, which is what makes a preview read as the product
           * rather than as a stock photo of a car.
           *
           * The business page gets its own, because the thing being shared
           * there is a fleet console and a phone-in-hand image would promise
           * the wrong product to the wrong reader. Everything else shares the
           * default; per-page art for twenty pages is a cost with no return.
           *
           * JPEG, not WebP, and that is deliberate. Everything else in
           * public/marketing/ is WebP and these two cost 48KB and 70KB as
           * JPEG against 46KB and 62KB as WebP, so the saving was real but
           * tiny. WhatsApp is the channel this whole tag exists to serve and
           * its crawler has a long history of rendering nothing for a WebP
           * og:image. Paying 10KB to remove that risk is not a close call.
           * Both sit far under the ~300KB a preview fetch will pull.
           *
           * twitter:card alone is enough: Twitter falls back to the og:*
           * values for title, description and image, so repeating them here
           * would be three more strings to keep in sync for no gain.
           */
          const OG_IMAGE = route === '/website/business'
            ? '/marketing/og-business.jpg'
            : '/marketing/og-main.jpg';
          const social = origin ? [
            `<meta property="og:type" content="${route.startsWith('/website/guides/') ? 'article' : 'website'}" />`,
            `<meta property="og:site_name" content="Car Reminder" />`,
            `<meta property="og:locale" content="he_IL" />`,
            `<meta property="og:url" content="${escape(origin + route)}" />`,
            `<meta property="og:image" content="${escape(origin + OG_IMAGE)}" />`,
            `<meta property="og:image:width" content="1200" />`,
            `<meta property="og:image:height" content="630" />`,
            `<meta property="og:image:alt" content="${escape('Car Reminder, ניהול רכב, אופנוע וכלי שיט')}" />`,
            `<meta name="twitter:card" content="summary_large_image" />`,
          ].join('') : '';
          const schema = origin && route !== '/website/vehicle-check' ? `<script id="cm-seo-schema" type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', name: meta.title, description: meta.description, url: origin + route, inLanguage: 'he' }).replaceAll('<', '\\u003c')}</script>` : '';
          const hebrew400 = assets.find(name => /^rubik-hebrew-400-normal-.*\.woff2$/.test(name));
          const hebrew700 = assets.find(name => /^rubik-hebrew-700-normal-.*\.woff2$/.test(name));
          if (!hebrew400 || !hebrew700) throw new Error('Hebrew Rubik 400/700 files were not emitted');
          const fontPreload = [hebrew400, hebrew700].map(name => `<link rel="preload" href="/assets/${name}" as="font" type="font/woff2" crossorigin />`).join('');
          const heroPreload = route === '/website'
            ? '<link rel="preload" as="image" href="/marketing/hero-land-cruiser-800.webp" imagesrcset="/marketing/hero-land-cruiser-390.webp 390w, /marketing/hero-land-cruiser-800.webp 800w, /marketing/hero-land-cruiser.webp 1672w" imagesizes="100vw" fetchpriority="high" />'
            : '';
          html = html.replace('</head>', `${marketingCss.map(name => `<link rel="stylesheet" href="/assets/${name}" />`).join('')}${heroPreload}${fontPreload}<meta name="robots" content="${origin && route !== '/website/vehicle-check' ? 'index,follow' : 'noindex,follow'}" /><meta property="og:title" content="${escape(meta.title)}" /><meta property="og:description" content="${escape(meta.description)}" />${social}${canonical}${schema}${GA4_SNIPPET}</head>`);
          html = deferMarketingSpa(html);
          const destination = path.join(output, route.slice(1), 'index.html');
          await fs.mkdir(path.dirname(destination), { recursive: true });
          await fs.writeFile(destination, html);
        }
        if (origin) {
          const lastmodByRoute = {
            '/website/accident-documentation': '2026-12-27',
            ...Object.fromEntries([
              ...guides.filter(item => item.lastmod).map(item => [`/website/guides/${item.slug}`, item.lastmod]),
              ...productPages.filter(item => item.lastmod).map(item => [`/website/${item.slug}`, item.lastmod]),
            ]),
          };
          const urls = marketingRoutes.filter(route => route !== '/website/vehicle-check').map(route => {
            const lastmod = lastmodByRoute[route] ? `<lastmod>${escape(lastmodByRoute[route])}</lastmod>` : '';
            return `<url><loc>${escape(origin + route)}</loc>${lastmod}</url>`;
          }).join('');
          await fs.writeFile(path.join(output, 'website/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
        }
        // robots.txt is emitted here, not shipped from public/, so that the
        // SAME switch that decides index-vs-noindex decides this too. A
        // static public/robots.txt would say "Allow: /" on every test
        // deployment as well, and that matters more than it looks: Vercel's
        // automatic noindex on preview URLs stops applying once a custom
        // domain is attached, which would leave a test copy of the whole
        // site crawlable and competing with production for the same terms.
        //
        // Production gets crawl access plus the sitemap. Anything without a
        // configured origin (previews, staging, local builds) gets a blanket
        // Disallow. Note the deliberate asymmetry with /website/vehicle-check,
        // which is crawlable-but-noindex: there we WANT the crawler to read
        // the noindex so an externally linked URL drops out of the index.
        // Here there are no external links to protect against, so refusing
        // the crawl outright is both cheaper and stricter.
        await writeMarketingDiscoveryFiles(output, origin, config.root);
        const vehicleCheckChunk = assets.find(name => /^VehicleCheck-.*\.js$/.test(name));
        if (vehicleCheckChunk) {
          const spaPath = path.join(output, 'index.html');
          let spaHtml = await fs.readFile(spaPath, 'utf8');
          if (!spaHtml.includes('data-cr-vehicle-check-preload')) {
            spaHtml = spaHtml.replace('</head>', `<script data-cr-vehicle-check-preload>(function(){var p=location.pathname||"";if(p==="/vehicle-check"||p==="/vehicle-check/"){var l=document.createElement("link");l.rel="modulepreload";l.href="/assets/${vehicleCheckChunk}";l.crossOrigin="";document.head.appendChild(l);}})();</script></head>`);
            await fs.writeFile(spaPath, spaHtml);
          }
        }
        console.info(`Marketing: rendered ${marketingRoutes.length} local pages (${origin ? 'configured canonical origin' : 'noindex preview'}), robots.txt ${origin ? 'allows crawling' : 'disallows all'}.`);
      } finally { await server.close(); }
    },
  };
}
