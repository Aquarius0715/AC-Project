/** Verify and export role books from the same standalone HTML used for offline reading. */
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const requireFromWeb = createRequire(path.join(__dirname, '../service/web/package.json'));
const playwright = requireFromWeb('playwright');
const roles = ['customer', 'admin', 'contractor', 'technician'];
const locales = ['en', 'ja', 'ms', 'id'];

async function verify(page, filename, locale) {
  await page.goto(pathToFileURL(filename).href, { waitUntil: 'load', timeout: 120_000 });
  const problems = await page.evaluate(async ({ locale }) => {
    await document.fonts.ready;
    const errors = [];
    if (document.documentElement.lang !== locale) errors.push('Language differs from filename');
    const ids = new Set();
    for (const element of document.querySelectorAll('[id]')) {
      if (ids.has(element.id)) errors.push('Duplicate ID ' + element.id);
      ids.add(element.id);
    }
    for (const a of document.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href');
      if (!href.startsWith('#') || !ids.has(decodeURIComponent(href.slice(1)))) errors.push('Broken or external book link ' + href);
    }
    for (const figure of document.querySelectorAll('figure.panel')) {
      const markers = [...figure.querySelectorAll('[data-number]')].map(x => x.dataset.number).sort();
      const notes = [...figure.querySelectorAll('.ref-number')].map(x => x.textContent).sort();
      if (markers.join(',') !== notes.join(',')) errors.push('Marker/legend mismatch ' + figure.querySelector('figcaption')?.id);
      for (const entry of figure.querySelectorAll('.callouts li')) {
        const note = entry.querySelector('.control-note')?.textContent.trim();
        if (!note || note === entry.querySelector('strong')?.textContent.trim()) {
          errors.push('Missing explanation for ' + entry.id);
        }
      }
      if (!figure.querySelector('use')?.getBBox().width) errors.push('Screenshot missing');
      if (figure.dataset.context) {
        const photo = document.getElementById(figure.querySelector('use').getAttribute('href').slice(1));
        const crop = figure.querySelector('clipPath rect');
        const minimum = figure.dataset.context === 'overview' ? [1, 1] : [.62, .48];
        for (const [index, axis] of ['width', 'height'].entries()) {
          if (+crop.getAttribute(axis) < Math.round(+photo.getAttribute(axis) * minimum[index])) {
            errors.push('Screenshot loses its context: ' + figure.querySelector('figcaption').id);
          }
        }
      }
    }
    if (document.querySelector('.controls, .additional')) errors.push('The unnumbered label list was rendered');
    for (const reference of document.querySelectorAll('.figure-ref')) {
      const target = document.getElementById(reference.hash.slice(1));
      if (!target?.querySelector('.ref-number')) errors.push('Procedure link does not point to a figure legend: ' + reference.hash);
    }
    for (const photo of document.querySelectorAll('.image-library image')) {
      const img = new Image();
      img.src = photo.getAttribute('href');
      await img.decode().catch(() => errors.push('Invalid screenshot ' + photo.id));
    }
    if (!document.querySelector('nav a[href="#common-sign-in"]')) errors.push('Sign-in missing from contents');
    const markers = [...document.querySelectorAll('#common-sign-in [data-number]')];
    if (markers.length < 3) errors.push('Sign-in fields or submit button were omitted');
    for (const [screen, minimum] of Object.entries({
      'common-reset': 4, 'common-reset-sent': 2, 'common-reset-email': 2,
      'common-reset-change': 6, 'common-reset-done': 1,
    })) {
      if (!document.querySelector(`nav a[href="#${screen}"]`)) errors.push('Reset step missing from contents: ' + screen);
      if (document.querySelectorAll(`#${screen} [data-number]`).length < minimum) {
        errors.push('Reset step missing annotated controls or feedback: ' + screen);
      }
    }
    return { errors, screens: document.querySelectorAll('.screen').length, images: document.querySelectorAll('.image-library image').length,
      figures: document.querySelectorAll('figure.panel').length };
  }, { locale });
  if (problems.errors.length) throw new Error(problems.errors.join('\n'));
  return { screens: problems.screens, images: problems.images, figures: problems.figures };
}

async function run() {
  const executablePath = process.env.AC_MANUAL_CHROMIUM || undefined;
  const browser = await playwright.chromium.launch({ executablePath, args: ['--disable-dev-shm-usage'] });
  const selectors = new Set(process.argv.slice(2));
  try {
    for (const role of roles) {
      for (const locale of locales) {
        if (selectors.size && !selectors.has(role) && !selectors.has(locale) && !selectors.has(role + '/' + locale)) continue;
        const prefix = path.join(__dirname, role, locale);
        const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
        const external = [];
        await page.route('**/*', request => {
          const scheme = new URL(request.request().url()).protocol;
          if (scheme === 'file:' || scheme === 'data:') return request.continue();
          external.push(scheme);
          return request.abort();
        });
        const stats = await verify(page, prefix + '.html', locale);
        if (external.length) throw new Error('Network request in an offline book: ' + external.join(', '));
        const temp = prefix + '.print.tmp';
        await page.pdf({
          path: temp,
          preferCSSPageSize: true,
          printBackground: true,
          tagged: true,
          outline: true,
          displayHeaderFooter: true,
          headerTemplate: '<div></div>',
          footerTemplate: '<div style="font:8px sans-serif;color:#425a70;width:100%;margin:0 13mm;display:flex;justify-content:space-between"><span>AC Project</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
        });
        await fs.rename(temp, prefix + '.pdf');
        console.log(role, locale, stats, (await fs.stat(prefix + '.pdf')).size);
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
