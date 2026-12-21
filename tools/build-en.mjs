// Genera la version inglesa de la web en /en/ a partir de las paginas en
// castellano (la fuente de verdad) y de los textos de js/i18n.js.
//
//   node tools/build-en.mjs
//
// Vuelve a ejecutarlo cada vez que cambies un texto en espanol o en ingles:
// las paginas de /en/ no se editan a mano, se sobrescriben enteras.
//
// Que hace con cada pagina:
//  - cambia los textos marcados con data-i18n* por su version inglesa;
//  - pone lang="en", canonical, og:url, og:locale, og:title y og:description
//    propios (el bloque hreflang ya viene igual en las dos versiones);
//  - reescribe las rutas relativas: los recursos (css, js, imagenes, CV)
//    pasan a absolutas desde la raiz y los enlaces entre paginas a /en/...;
//  - marca EN como idioma activo en el selector.
// Si falta una traduccion lo avisa y deja el castellano, y termina con error
// para que no se publique a medias sin querer.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'en');
const SITE = 'https://nicolasvazquezgarcia.com';

/* --- Diccionario ----------------------------------------------------- */
const i18nSrc = fs.readFileSync(path.join(ROOT, 'js', 'i18n.js'), 'utf8');
const start = i18nSrc.indexOf('const I18N_EN = {');
const end = i18nSrc.indexOf('\n};', start);
if (start < 0 || end < 0) throw new Error('No encuentro I18N_EN en js/i18n.js');
const EN = new Function('return ' + i18nSrc.slice(start + 'const I18N_EN = '.length, end + 3).replace(/;\s*$/, ''))();

const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).map((f) => f.replace(/\.html$/, ''));
const pageSet = new Set(PAGES);

const escAttr = (v) => v.replace(/&(?![a-zA-Z]+;|#\d+;)/g, '&amp;').replace(/"/g, '&quot;');
const plain = (v) => v.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

const ATTR_CHANNELS = {
  'data-i18n-alt': 'alt',
  'data-i18n-aria': 'aria-label',
  'data-i18n-content': 'content',
  'data-i18n-step-title': 'data-step-title',
  'data-i18n-step-text': 'data-step-text',
  'data-i18n-light-name': 'data-light-name'
};
const PATH_ATTRS = ['href', 'src', 'data-lightbox-src', 'poster'];

function enPath(value) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return value; // externo o ancla
  const m = value.match(/^([^?#]*)(.*)$/);
  let base = m[1];
  const rest = m[2];
  if (base.startsWith('/')) {
    const name = base.slice(1);
    if (name === '' || name === 'index') return '/en/' + rest;
    if (pageSet.has(name)) return '/en/' + name + rest;
    return value; // recurso ya absoluto
  }
  base = base.replace(/\.html$/, '');
  if (base === 'index') return '/en/' + rest;
  if (pageSet.has(base)) return '/en/' + base + rest;
  return '/' + m[1] + rest; // recurso: absoluto desde la raiz
}

function getAttr(attrs, name) {
  const m = attrs.match(new RegExp('\\s' + name + '="([^"]*)"'));
  return m ? m[1] : null;
}
function setAttr(attrs, name, value) {
  const re = new RegExp('(\\s' + name + '=")[^"]*(")');
  if (re.test(attrs)) return attrs.replace(re, (_, a, b) => a + value + b);
  return attrs + ' ' + name + '="' + value + '"';
}

function build(page) {
  // Se normalizan los saltos de linea: git esta con core.autocrlf, asi que en
  // Windows el HTML puede venir con CRLF y los bloques que se buscan abajo
  // llevan \n. Sin esto el generador falla segun quien haya tocado el archivo.
  let html = fs.readFileSync(path.join(ROOT, page + '.html'), 'utf8').replace(/\r\n/g, '\n');
  const missing = [];
  const tr = (key) => {
    if (typeof EN[key] === 'string') return EN[key];
    missing.push(key);
    return null;
  };

  /* 1. Contenido de los elementos con data-i18n (de atras adelante). */
  const openRe = /<([a-zA-Z][\w-]*)(\s[^<>]*?\sdata-i18n="([^"]+)"[^<>]*?|\s+data-i18n="([^"]+)"[^<>]*?)>/g;
  const hits = [];
  let mm;
  while ((mm = openRe.exec(html))) hits.push({ tag: mm[1].toLowerCase(), key: mm[3] || mm[4], open: mm.index, inner: mm.index + mm[0].length });
  for (const h of hits.reverse()) {
    const re = new RegExp('<(/?)' + h.tag + '(?=[\\s>/])[^>]*>', 'gi');
    re.lastIndex = h.inner;
    let depth = 1;
    let close = -1;
    let t;
    while ((t = re.exec(html))) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) { close = t.index; break; }
    }
    if (close < 0) throw new Error(page + ': no cierra <' + h.tag + '> de ' + h.key);
    const value = tr(h.key);
    if (value !== null) html = html.slice(0, h.inner) + value + html.slice(close);
  }

  /* 2. Atributos de cada etiqueta de apertura: traducciones, rutas, idioma. */
  html = html.replace(/<([a-zA-Z][\w-]*)(\s[^<>]*?)?(\/?)>/g, (whole, tag, attrs, selfClose) => {
    if (!attrs) return whole;
    let a = attrs;
    for (const [channel, target] of Object.entries(ATTR_CHANNELS)) {
      const key = getAttr(a, channel);
      if (key === null) continue;
      const value = tr(key);
      if (value !== null) a = setAttr(a, target, escAttr(value));
    }
    const lang = getAttr(a, 'data-lang');
    if (lang !== null) {
      // Selector ES/EN: los href ya son absolutos y correctos; solo cambia cual esta activo.
      const active = lang === 'en';
      a = a.replace(/\sclass="[^"]*"/, ' class="lang-option' + (active ? ' is-active' : '') + '"');
      a = a.replace(/\saria-current="[^"]*"/, '');
      if (active) a += ' aria-current="true"';
      return '<' + tag + a + selfClose + '>';
    }
    if (tag.toLowerCase() === 'link' && /\srel="(?:canonical|alternate)"/.test(a)) return '<' + tag + a + selfClose + '>';
    for (const attr of PATH_ATTRS) {
      const v = getAttr(a, attr);
      if (v !== null) a = setAttr(a, attr, enPath(v));
    }
    // srcset: lista de "url descriptor" separada por comas; cada url se
    // reescribe igual que un src, o en /en/ apuntaria a /en/imagenes/...
    const ss = getAttr(a, 'srcset');
    if (ss !== null) {
      const fixed = ss.split(',').map(part => {
        const [url, ...desc] = part.trim().split(/\s+/);
        return [enPath(url), ...desc].join(' ');
      }).join(', ');
      a = setAttr(a, 'srcset', fixed);
    }
    return '<' + tag + a + selfClose + '>';
  });

  /* 2b. Textos que main.js copia de un data-* al cargar (pie del plegado del
     Rail Folding y momento del dia del 3DS Max). Se dejan ya escritos con el
     fotograma activo, para que el HTML no dependa del JS para estar en ingles. */
  const fill = (frameRe, attr, targetRe) => {
    const frame = html.match(frameRe);
    if (!frame) return;
    const value = getAttr(frame[0], attr);
    if (value === null) return;
    html = html.replace(targetRe, (_, a, b) => a + value + b);
  };
  const activeStep = /<img\b[^>]*\bis-active\b[^>]*\sdata-step-frame\b[^>]*>/;
  fill(activeStep, 'data-step-title', /(<strong data-step-title>)[^<]*(<\/strong>)/);
  fill(activeStep, 'data-step-text', /(<span data-step-text>)[^<]*(<\/span>)/);
  fill(/<img\b[^>]*\bis-active\b[^>]*\sdata-light-frame\b[^>]*>/, 'data-light-name', /(<output\b[^>]*\sdata-light-label\b[^>]*>)[^<]*(<\/output>)/);

  /* 3. Cabecera propia de la version inglesa. */
  const slug = page === 'index' ? '' : page;
  const esUrl = SITE + '/' + slug;
  const enUrl = SITE + '/en/' + slug;
  const titleKey = (html.match(/<title data-i18n="([^"]+)"/) || [])[1];
  const descKey = (html.match(/<meta name="description" data-i18n-content="([^"]+)"/) || [])[1];
  if (!titleKey || !descKey) throw new Error(page + ': falta data-i18n en <title> o en la meta description');

  const swaps = [
    ['<html lang="es">', '<html lang="en">'],
    ['<link rel="canonical" href="' + esUrl + '">', '<link rel="canonical" href="' + enUrl + '">'],
    ['<meta property="og:url" content="' + esUrl + '">', '<meta property="og:url" content="' + enUrl + '">'],
    ['<meta property="og:locale" content="es_ES">\n<meta property="og:locale:alternate" content="en_GB">',
      '<meta property="og:locale" content="en_GB">\n<meta property="og:locale:alternate" content="es_ES">']
  ];
  for (const [from, to] of swaps) {
    const n = html.split(from).length - 1;
    if (n !== 1) throw new Error(page + ': esperaba una vez "' + from + '" y aparece ' + n);
    html = html.replace(from, to);
  }
  const enTitle = EN[titleKey];
  const enDesc = EN[descKey];
  html = html.replace(/(<meta property="og:title" content=")[^"]*(")/, (_, a, b) => a + escAttr(plain(enTitle)) + b);
  html = html.replace(/(<meta property="og:description" content=")[^"]*(")/, (_, a, b) => a + escAttr(plain(enDesc)) + b);

  // Datos estructurados de la portada: cargo en ingles y URL propia.
  if (page === 'index') {
    const job = plain(EN['home.subtitle']);
    html = html.replace(/("jobTitle":\s*")[^"]*(")/, (_, a, b) => a + job + b);
    html = html.replace('"url": "' + SITE + '/"', '"url": "' + SITE + '/en/"');
  }

  html = html.replace('<!DOCTYPE html>\n', '<!DOCTYPE html>\n<!-- Generado por tools/build-en.mjs a partir de /' + page + '.html y js/i18n.js. No editar a mano. -->\n');

  fs.writeFileSync(path.join(OUT, page + '.html'), html);
  return missing;
}

fs.mkdirSync(OUT, { recursive: true });
let failed = false;
for (const page of PAGES) {
  const missing = build(page);
  if (missing.length) {
    failed = true;
    console.log('FALTA  en/' + page + '.html: ' + [...new Set(missing)].join(', '));
  } else {
    console.log('ok     en/' + page + '.html');
  }
}
if (failed) {
  console.log('\nHay textos sin traducir en js/i18n.js: se han dejado en castellano.');
  process.exit(1);
}
