import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { marketingRoutes, guides, productPages, marketingMetadata } from '../src/lib/marketingContent.js';

assert.equal(new Set(marketingRoutes).size, marketingRoutes.length, 'Routes must be unique');
const pages = new Map();
for (const route of marketingRoutes) {
  const html = await fs.readFile(path.join('dist', route, 'index.html'), 'utf8');
  pages.set(route, html);
  assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1, `${route}: one primary heading`);
  assert.ok(html.includes(marketingMetadata(route).title), `${route}: route-specific title is in the initial HTML`);
  assert.ok(!html.includes('id="cr-boot-fallback"'), `${route}: no boot screen in crawlable content`);
  assert.ok(!html.includes('src="./'), `${route}: assets must resolve from deep links`);
  assert.ok(!html.includes('/src/assets/'), `${route}: no development-only assets`);
  for (const match of html.matchAll(/(?:src|href)="(\/(?:assets|marketing)\/[^"?#]+)"/g)) {
    await fs.access(path.join('dist', match[1]));
  }
}
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
function decodeHtml(html) {
  return html.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
for (const page of [...guides, ...productPages]) {
  const route = `/website/${guides.includes(page) ? 'guides/' : ''}${page.slug}`;
  // A page may be rendered by its own component rather than the shared
  // sections list (the child-reminder page is), so there is nothing to assert
  // about section text for it. Guard rather than crash: this check exists to
  // prove sections are crawlable, not to require that every page have them.
  if (!Array.isArray(page.sections)) continue;
  const html = pages.get(route);
  const decoded = decodeHtml(html);
  for (const [heading, paragraph] of page.sections) {
    assert.ok(decoded.includes(heading) || html.includes(heading), `${route}: section heading is available without JavaScript`);
    if (Array.isArray(paragraph)) {
      assert.ok(html.includes('<ol'), `${route}: numbered steps render as a list without JavaScript`);
      for (const step of paragraph) {
        assert.ok(html.includes(escapeHtml(step)) || decoded.includes(step), `${route}: numbered step is available without JavaScript`);
      }
    } else {
      assert.ok(html.includes(escapeHtml(paragraph)) || decoded.includes(paragraph), `${route}: full article is available without JavaScript`);
    }
  }
}
for (const [route, html] of pages) {
  for (const match of html.matchAll(/href="(\/website[^"?]*)"/g)) {
    const [target, anchor] = match[1].split('#');
    assert.ok(pages.has(target), `${route}: unknown website link ${target}`);
    if (anchor) assert.ok(pages.get(target).includes(`id="${anchor}"`), `${route}: missing anchor ${anchor}`);
  }
}
assert.ok(pages.get('/website/vehicle-check').includes('noindex,follow'), 'Vehicle reports must not be indexed');

const robots = await fs.readFile(path.join('dist', 'robots.txt'), 'utf8');
const productionSitemap = await fs.access(path.join('dist', 'website', 'sitemap.xml')).then(() => true, () => false);
if (productionSitemap) {
  const sitemap = await fs.readFile(path.join('dist', 'website', 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://car-reminder.app/website/guides/periodic-service</loc><lastmod>2026-12-27</lastmod>'), 'production sitemap lists periodic-service with lastmod 2026-12-27');
  assert.ok(sitemap.includes('<loc>https://car-reminder.app/website/guides/test-reminder</loc><lastmod>2026-12-27</lastmod>'), 'production sitemap lists test-reminder with lastmod 2026-12-27');
  assert.ok(robots.includes('Content-Signal: search=yes, ai-input=yes, ai-train=no'), 'production robots.txt must publish Content Signals');
  const llms = await fs.readFile(path.join('dist', 'llms.txt'), 'utf8');
  const approved = await fs.readFile(path.join('scripts', 'llms.txt.source'), 'utf8');
  assert.equal(llms, approved, 'production llms.txt must match the approved source byte for byte');
} else {
  assert.equal(robots, 'User-agent: *\nDisallow: /\n', 'preview robots.txt must disallow all crawling');
  await fs.access(path.join('dist', 'llms.txt')).then(
    () => { throw new Error('preview builds must not emit llms.txt'); },
    error => { if (error.code !== 'ENOENT') throw error; },
  );
}

const GTAG_URL = 'gtag/js?id=G-6Q6XS6C8B0';
const rootHtml = await fs.readFile(path.join('dist', 'index.html'), 'utf8');
assert.equal((rootHtml.match(/<title>/g) || []).length, 1, 'root: one title');
assert.ok(rootHtml.includes('<title>CarReminders</title>'), 'root title is unchanged');
assert.equal((rootHtml.match(new RegExp(GTAG_URL.replace(/[?]/g, '\\?'), 'g')) || []).length, 0, 'root HTML must not contain the contiguous gtag URL, or every marketing page inherits a second copy');
assert.ok(rootHtml.includes('__crStoreClicks'), 'root: store-click listener is in the shell');
assert.ok(rootHtml.includes('__crGtag'), 'root: gated gtag loader is in the shell');
assert.ok(rootHtml.includes('car-reminder.app'), 'root: loader names the production host');
assert.ok(!rootHtml.includes("gtag('config','G-6Q6XS6C8B0')"), 'root: no ungated marketing config');
for (const [route, html] of pages) {
  const urls = html.match(new RegExp(GTAG_URL.replace(/[?]/g, '\\?'), 'g')) || [];
  assert.equal(urls.length, 1, `${route}: exactly one gtag script URL`);
  assert.equal((html.match(/gtag\('config','G-6Q6XS6C8B0'\)/g) || []).length, 1, `${route}: original config call is unchanged and not duplicated`);
  assert.ok(html.includes('__crStoreClicks'), `${route}: store-click listener is present`);
}
assert.ok(pages.get('/website').includes('data-link-location="download"'), '/website download block is labeled');
assert.ok(pages.get('/website/guides/test-reminder').includes('data-link-location="guide_cta"'), 'guide download block is labeled guide_cta');
assert.ok(!pages.get('/website/guides/test-reminder').includes('data-link-location="download"'), 'a guide page does not also label the same block download');
assert.ok(pages.get('/website/vehicle-lookup').includes('data-link-location="hero"'), 'vehicle lookup hero store links are labeled');
assert.ok(pages.get('/website/vehicle-lookup').includes('data-link-location="download"'), 'vehicle lookup keeps the bottom download block');
assert.ok(pages.get('/website/test-insurance-reminders').includes('data-link-location="hero"'), 'reminders hero store links are labeled');
assert.ok(pages.get('/website/accident-documentation').includes('data-link-location="hero"'), 'accident documentation hero store links are labeled');
assert.ok(pages.get('/website/child-in-car-reminder').includes('data-link-location="page_cta"'), 'child reminder store links are labeled page_cta');
assert.ok(!pages.get('/website/child-in-car-reminder').includes('data-link-location="download"'), 'child reminder page does not render the shared download block');
for (const file of ['src/pages/Marketing.jsx', 'src/lib/marketingContent.js', 'src/lib/marketingSpecialties.js']) {
  assert.ok(!/[\u2013\u2014]/.test(await fs.readFile(file, 'utf8')), `${file}: no long dashes`);
}
/*
 * Headings must read as WORDS to a crawler.
 *
 * Every two-line heading on this site is written as `text<br /><em>more</em>`,
 * and <br> contributes no space to textContent. So "גם לכלי השיט<br />יש מקום"
 * reached Google and every screen reader as "השיטיש", a token that is not a
 * word. Nine headings were like this, including the homepage h1, and nothing
 * looked wrong on screen because the line break renders exactly as intended.
 * A {' '} before each <br /> fixes it invisibly, which is precisely why it
 * needs a gate: the next heading someone adds will be written the old way.
 */
const norm = (s) => s.replace(/\s+/g, ' ').trim();
let multiLineHeadings = 0;
for (const [route, html] of pages) {
  for (const match of html.matchAll(/<(h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const inner = match[2];
    if (!/<br\s*\/?>/.test(inner)) continue;
    multiLineHeadings++;
    const asRead = norm(inner.replace(/<[^>]+>/g, ''));
    const asIntended = norm(inner.replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, ''));
    assert.equal(asRead, asIntended, `${route}: heading runs words together across the line break: "${asRead}"`);
  }
}

/*
 * Search-result budgets. A title over 60 characters is truncated with an
 * ellipsis, and a description under ~110 leaves result space unused. Both are
 * invisible locally: the page looks fine, the cost is paid in a listing nobody
 * on the team ever looks at. Duplicates are worse than either, because two
 * pages competing on one title is how a site teaches Google to ignore one.
 */
const seenTitles = new Map();
const seenDescriptions = new Map();
for (const route of marketingRoutes) {
  const { title, description } = marketingMetadata(route);
  // The approved periodic-service title is 69 characters with the brand suffix.
  // Keep the 60-character budget for every other marketing route.
  const titleBudget = route === '/website/guides/periodic-service' ? 69 : 60;
  assert.ok(title.length <= titleBudget, `${route}: title is ${title.length} chars, over the ${titleBudget} that fit a result`);
  assert.ok(description.length >= 110 && description.length <= 160,
    `${route}: description is ${description.length} chars, outside 110-160`);
  assert.ok(!seenTitles.has(title), `${route}: duplicate title, also used by ${seenTitles.get(title)}`);
  assert.ok(!seenDescriptions.has(description), `${route}: duplicate description, also used by ${seenDescriptions.get(description)}`);
  seenTitles.set(title, route);
  seenDescriptions.set(description, route);
}

/*
 * Every prerendered route needs a Vercel rewrite, or the crawler never sees it.
 *
 * vercel.json ends with a catch-all that sends anything unmatched to
 * /index.html, the APP shell. A marketing route missing its rewrite therefore
 * still WORKS for a human — the SPA boots and React Router draws the page — so
 * nothing looks broken. Googlebot gets the app shell instead: no prerendered
 * copy, no canonical, no description. The page is invisible to search while
 * appearing fine to everyone who checks it in a browser.
 *
 * That is exactly what happened to /website/accessibility and
 * /website/child-in-car-reminder, and it is a silent failure, so it needs a
 * gate rather than a habit.
 */
const vercel = JSON.parse(await fs.readFile('vercel.json', 'utf8'));
const rewritten = new Set(vercel.rewrites.map(rule => rule.source.replace(/\/$/, '')));
for (const route of marketingRoutes) {
  assert.ok(rewritten.has(route), `${route}: no vercel.json rewrite, so the crawler would get the app shell instead of the prerendered page`);
}
const catchAll = vercel.rewrites[vercel.rewrites.length - 1];
assert.ok(catchAll.source.startsWith('/((?!'), 'the catch-all rewrite must stay last, or the routes above never match');

console.log(`Marketing checks passed: ${pages.size} pages, crawlable copy, headings, links, assets, report privacy, punctuation, ${multiLineHeadings} spaced line breaks, title/description budgets.`);

function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
}

const homeHtml = pages.get('/website');
const homeSchema = jsonLd(homeHtml).find(block => block['@type'] === 'MobileApplication');
assert.ok(homeSchema, '/website: MobileApplication JSON-LD is in the initial HTML');
assert.ok(!JSON.stringify(homeSchema).includes('aggregateRating'), '/website: no aggregate rating on the app');
assert.equal(homeSchema.offers, undefined);
assert.equal(homeSchema.price, undefined);
assert.deepEqual(homeSchema.installUrl, [
  'https://apps.apple.com/app/carreminder/id6764073107',
  'https://play.google.com/store/apps/details?id=com.carreminder.app',
]);

for (const guide of guides) {
  const route = `/website/guides/${guide.slug}`;
  const html = pages.get(route);
  const blocks = jsonLd(html);
  const graph = blocks.find(block => Array.isArray(block['@graph']));
  assert.ok(graph, `${route}: Article graph is in the initial HTML`);
  assert.deepEqual(graph['@graph'].map(node => node['@type']), ['BreadcrumbList', 'Article']);
  assert.equal(graph['@graph'][1].headline, guide.heading || guide.title);
  const faqBlocks = blocks.filter(block => block['@type'] === 'FAQPage');
  if (guide.faq?.length) {
    assert.equal(faqBlocks.length, 1, `${route}: exactly one FAQPage JSON-LD block`);
    assert.deepEqual(faqBlocks[0].mainEntity.map(item => item.name), guide.faq.map(([question]) => question));
    for (const [question, answer] of guide.faq) {
      assert.ok(html.includes(escapeHtml(question)) || decodeHtml(html).includes(question), `${route}: FAQ question is visible without JavaScript`);
      assert.ok(html.includes(escapeHtml(answer)) || decodeHtml(html).includes(answer), `${route}: FAQ answer is visible without JavaScript`);
    }
  } else {
    assert.equal(faqBlocks.length, 0, `${route}: guides without faq stay without FAQPage`);
  }
}

assert.ok(pages.get('/website/guides/plate-check').includes('href="/website/vehicle-check"'), 'plate-check keeps its vehicle-check link');
assert.ok(pages.get('/website/inactive-vehicles').includes('href="/website/vehicle-check"'), 'inactive-vehicles keeps its vehicle-check link');
for (const route of ['/website/guides/plate-check', '/website/inactive-vehicles', '/website/test-insurance-reminders']) {
  assert.ok(pages.get(route).includes('href="/website/vehicle-lookup"'), `${route}: links to vehicle lookup`);
}
for (const route of ['/website/test-insurance-reminders', '/website/guides/test-reminder', '/website/vehicle-lookup']) {
  assert.ok(pages.get(route).includes('href="/website/child-in-car-reminder"'), `${route}: links to the child reminder`);
}
for (const route of ['/website/documents', '/website/guides/maintenance-log', '/website/guides/test-reminder']) {
  assert.ok(pages.get(route).includes('href="/website/guides/vehicle-documents"'), `${route}: links to the documents guide`);
}
assert.ok(pages.get('/website/guides/periodic-service').includes('href="/website/guides/maintenance-log"'), 'periodic-service links to the maintenance-log guide');
assert.ok(pages.get('/website/guides/periodic-service').includes('href="/website/test-insurance-reminders"'), 'periodic-service links to reminders');
assert.ok(pages.get('/website/guides/periodic-service').includes('href="/website/documents"'), 'periodic-service links to documents');
assert.ok(pages.get('/website').includes('href="/website/guides/periodic-service"'), 'homepage guides index links to periodic-service');
assert.ok(pages.get('/website/accident-documentation').includes('href="/website/documents"'), 'accident documentation links to documents');
assert.ok(pages.get('/website/accident-documentation').includes('href="/website/vehicle-lookup"'), 'accident documentation links to vehicle lookup');
assert.ok(pages.get('/website/accident-documentation').includes('href="/website/test-insurance-reminders"'), 'accident documentation links to reminders');

const maintenanceHtml = pages.get('/website/guides/maintenance-log');
const maintenanceDecoded = decodeHtml(maintenanceHtml);
const maintenanceGuide = guides.find(guide => guide.slug === 'maintenance-log');
assert.ok(maintenanceHtml.includes('<h2>שאלות נפוצות</h2>'), 'maintenance-log renders the visible FAQ heading');
assert.ok(maintenanceHtml.includes('href="/website/documents"'), 'maintenance-log links to documents');
assert.ok(maintenanceHtml.includes('href="/website/test-insurance-reminders"'), 'maintenance-log links to reminders');
assert.ok(!maintenanceHtml.includes('href="/website/guides/periodic-service"'), 'maintenance-log does not link to the unpublished periodic-service guide');
for (const [question, answer] of maintenanceGuide.faq) {
  assert.ok(maintenanceDecoded.includes(question), `maintenance-log FAQ question is crawlable: ${question}`);
  assert.ok(maintenanceDecoded.includes(answer), `maintenance-log FAQ answer is crawlable: ${question}`);
}
const maintenanceFaq = jsonLd(maintenanceHtml).find(block => block['@type'] === 'FAQPage');
assert.ok(maintenanceFaq, 'maintenance-log FAQPage JSON-LD is in the initial HTML');
assert.deepEqual(maintenanceFaq.mainEntity.map(item => item.name), maintenanceGuide.faq.map(([question]) => question));
assert.deepEqual(maintenanceFaq.mainEntity.map(item => item.acceptedAnswer.text), maintenanceGuide.faq.map(([, answer]) => answer));
for (const guide of guides.filter(item => !item.faq?.length)) {
  const html = pages.get(`/website/guides/${guide.slug}`);
  assert.ok(!html.includes('<h2>שאלות נפוצות</h2>'), `${guide.slug}: guides without faq stay unchanged`);
  assert.ok(!jsonLd(html).some(block => block['@type'] === 'FAQPage'), `${guide.slug}: no FAQPage without faq`);
}
assert.ok(pages.get('/website/documents').includes('href="/website/guides/maintenance-log"'), 'documents links to the maintenance-log guide');
assert.ok(pages.get('/website/test-insurance-reminders').includes('href="/website/guides/maintenance-log"'), 'reminders page links to the maintenance-log guide');
assert.ok(pages.get('/website/guides/vehicle-documents').includes('href="/website/guides/maintenance-log"'), 'vehicle-documents guide links to the maintenance-log guide');

assert.equal((homeHtml.match(/\/marketing\/cards\/[^"]+\.webp/g) || []).length, 8, 'homepage category cards use the resized files');
assert.ok(homeHtml.includes('type="image/avif"'), 'category cards offer AVIF');
assert.ok(homeHtml.includes('width="840"'), 'category cards keep width');
assert.ok(homeHtml.includes('height="473"'), 'category cards keep height');
const lcp = homeHtml.match(/<img[^>]*hero-land-cruiser\.webp[^>]*>/);
assert.ok(lcp, 'the first hero image is in the initial HTML');
assert.ok(!lcp[0].includes('loading="lazy"'), 'the LCP hero image is not lazy');
assert.ok(lcp[0].includes('loading="eager"'), 'the LCP hero image loads eagerly');
assert.ok(lcp[0].includes('fetchpriority="high"'), 'the LCP hero image keeps fetchpriority high');
assert.ok(homeHtml.includes('hero-land-cruiser-390.webp'), 'homepage HTML offers a 390w hero');
assert.ok(homeHtml.includes('hero-land-cruiser-800.webp'), 'homepage HTML offers an 800w hero');
assert.ok(homeHtml.includes('rel="preload"') && homeHtml.includes('rubik-hebrew-400-normal-'), 'homepage preloads Hebrew Rubik 400');
assert.ok(homeHtml.includes('rubik-hebrew-700-normal-'), 'homepage preloads Hebrew Rubik 700');
assert.ok(homeHtml.includes('data-cr-defer-spa'), 'homepage defers the SPA bundle until after LCP');
assert.ok(!/<script type="module"[^>]*src="\/assets\/index-/.test(homeHtml), 'homepage does not start the SPA bundle in the first HTML');
assert.ok(homeHtml.includes('cm-check-form'), 'homepage defer script still intercepts the plate form');
const testReminderHtml = pages.get('/website/guides/test-reminder');
assert.ok(testReminderHtml.includes('cm-test-check-form'), 'test reminder prerender includes the validity form');
assert.ok(testReminderHtml.includes('דצמבר 2026'), 'test reminder shows the December 2026 freshness date');
assert.ok(testReminderHtml.includes('נבדק: דצמבר 2026'), 'test reminder shows the checked date');
assert.ok(!testReminderHtml.includes('אוקטובר 2026'), 'test reminder does not keep the October 2026 freshness date');
assert.ok(testReminderHtml.includes('https://www.gov.il/he/service/car_licence_renewal'), 'test reminder keeps the gov.il source');
assert.ok(testReminderHtml.includes('https://www.calcalist.co.il/local_news/car/article/syxw4tzxfx'), 'test reminder cites Calcalist');
assert.ok(testReminderHtml.includes('"dateModified":"2026-12-27"'), 'test reminder Article JSON-LD has dateModified 2026-12-27');
const testReminderFaq = jsonLd(testReminderHtml).flatMap(block => Array.isArray(block['@graph']) ? block['@graph'] : [block]).filter(node => node['@type'] === 'FAQPage');
assert.equal(testReminderFaq.length, 1, 'test reminder has exactly one FAQPage JSON-LD block');
assert.equal(testReminderFaq[0].mainEntity.length, 3, 'test reminder FAQPage has the 3 approved questions');
assert.ok(!pages.get('/website/guides/maintenance-log').includes('dateModified'), 'maintenance-log JSON-LD does not receive a dateModified from the test-reminder refresh');
assert.ok(testReminderHtml.includes('data-cr-defer-spa'), 'test reminder defers the SPA bundle until after LCP');
assert.ok(testReminderHtml.includes('__crTestCheckPending'), 'test reminder holds a pre-hydration submit until React hydrates');
assert.ok(testReminderHtml.includes('__crTestCheckDraft'), 'test reminder preserves the typed plate across hydration');
assert.ok(testReminderHtml.includes('id="cm-test-plate"'), 'test reminder plate field is in the initial HTML');
assert.ok(!/<script type="module"[^>]*src="\/assets\/index-/.test(testReminderHtml), 'test reminder does not start the SPA bundle in the first HTML');
assert.ok(!testReminderHtml.includes('cm-test-faq'), 'test reminder does not keep a second FAQ block beside the shared guide FAQ');

function faqPageCount(html) {
  return jsonLd(html).flatMap(block => Array.isArray(block['@graph']) ? block['@graph'] : [block]).filter(node => node['@type'] === 'FAQPage').length;
}
function visibleFaqCount(html) {
  return (html.match(/<section class="cm-section cm-faq"/g) || []).length;
}
for (const route of ['/website/guides/test-reminder', '/website/guides/maintenance-log', '/website/accident-documentation']) {
  const html = pages.get(route);
  assert.equal(faqPageCount(html), 1, `${route}: exactly one FAQPage JSON-LD block`);
  assert.equal(visibleFaqCount(html), 1, `${route}: exactly one visible FAQ section`);
  assert.equal((html.match(/<h2>שאלות נפוצות<\/h2>/g) || []).length, 1, `${route}: exactly one visible FAQ heading`);
}
assert.ok(!homeHtml.includes('/marketing/hero-harley.webp'), 'later hero slides are not in the first HTML');
await fs.access(path.join('dist', 'marketing/hero-land-cruiser-390.webp'));
await fs.access(path.join('dist', 'marketing/hero-land-cruiser-800.webp'));
for (const match of homeHtml.matchAll(/srcset="(\/marketing\/cards\/[^"]+\.avif)"/g)) {
  await fs.access(path.join('dist', match[1]));
}
