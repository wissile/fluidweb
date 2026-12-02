// Builds the translated site: dist/es/, dist/pt/, dist/fr/ (the languages in site.config.json).
// Runs after build-dist.js:   npm run build
//
// Each page listed in site.config.json "translatedPages" is read from dist/ in English, its text is
// swapped for the translation, its links to other translated pages get the language prefix, and it
// is written to dist/<lang>/. Every page gets the language menu in the header, and the translated
// pages get hreflang links so search engines show each visitor their language.
//
// Translations live in tools/i18n/:
//   strings.json   id -> English text, made by tools/i18n-extract.js from the built pages
//   dynamic.json   ids of text that scripts write (the builder, the forms); sent to the browser
//   patterns.json  sentences with a changing part, such as "Remove {name}"
//   es.json ...    id -> translation, one file per language
// A sentence without a translation stays in English, and the build lists how many there are.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { walkPage } = require('./i18n-html.js')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')
const dir = path.join(__dirname, 'i18n')
const config = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'))
const SITE_URL = String(config.siteUrl || '').replace(/\/+$/, '')
const LANGS = config.languages || []
if (LANGS.length < 2) {
  console.log('i18n: one language configured, nothing to translate')
  process.exit(0)
}
const BASE = LANGS[0]
const OTHERS = LANGS.slice(1)
const PAGES = config.translatedPages || []
const PAGE_SET = new Set(PAGES)
const readJson = (name, fallback) => {
  const file = path.join(dir, name)
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback
}
const strings = readJson('strings.json', {})
const dynamic = new Set(readJson('dynamic.json', []))
const patterns = readJson('patterns.json', [])

const fileOf = (page) => `${page === '' ? 'index' : page}.html`
const urlOf = (page, lang) => (lang.code === BASE.code ? `/${page}` : `/${lang.code}/${page}`)
const absolute = (page, lang) => `${SITE_URL}${urlOf(page, lang)}`
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 8)

// The page part of an internal address: "/pricing#x" -> "pricing", "/" -> "".
function pageOfHref(href) {
  const match = /^\/(?!\/)([^?#]*)([?#].*)?$/.exec(href)
  if (!match) return null
  return { page: match[1].replace(/\/$/, ''), rest: match[2] || '' }
}
function localHref(href, lang) {
  const found = pageOfHref(href)
  if (!found || !PAGE_SET.has(found.page) || found.page === '404') return href
  return `/${lang.code}/${found.page}${found.rest}`
}

// ---- The language menu ----

const FLAGS = {
  us: '<svg viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#b22234"/><path d="M0 2.3h30M0 5.4h30M0 8.5h30M0 11.6h30M0 14.7h30M0 17.8h30" stroke="#fff" stroke-width="1.55"/><rect width="13" height="10.8" fill="#3c3b6e"/><g fill="#fff"><circle cx="2.2" cy="2" r=".6"/><circle cx="5.4" cy="2" r=".6"/><circle cx="8.6" cy="2" r=".6"/><circle cx="11" cy="2" r=".6"/><circle cx="3.8" cy="4.2" r=".6"/><circle cx="7" cy="4.2" r=".6"/><circle cx="10.2" cy="4.2" r=".6"/><circle cx="2.2" cy="6.4" r=".6"/><circle cx="5.4" cy="6.4" r=".6"/><circle cx="8.6" cy="6.4" r=".6"/><circle cx="11" cy="6.4" r=".6"/><circle cx="3.8" cy="8.6" r=".6"/><circle cx="7" cy="8.6" r=".6"/><circle cx="10.2" cy="8.6" r=".6"/></g></svg>',
  es: '<svg viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#c60b1e"/><rect y="5" width="30" height="10" fill="#ffc400"/></svg>',
  br: '<svg viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#009b3a"/><path d="M15 2.4 27.2 10 15 17.6 2.8 10z" fill="#fedf00"/><circle cx="15" cy="10" r="4.6" fill="#002776"/><path d="M10.6 8.9c3-.6 6.3-.2 8.8 1.4" stroke="#fff" stroke-width=".8" fill="none"/></svg>',
  fr: '<svg viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#fff"/><rect width="10" height="20" fill="#002395"/><rect x="20" width="10" height="20" fill="#ed2939"/></svg>',
}
const LABEL = { en: 'Language', es: 'Idioma', pt: 'Idioma', fr: 'Langue' }
const CHEVRON = '<svg class="lang-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
const CHECK = '<svg class="lang-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'

function menuHTML(page, current) {
  const translated = PAGE_SET.has(page)
  const label = LABEL[current.code] || LABEL.en
  const items = LANGS.map((lang) => {
    const href = translated ? urlOf(page, lang) : urlOf('', lang)
    const on = lang.code === current.code
    return `<a role="menuitemradio" aria-checked="${on}" href="${href}" hreflang="${lang.hreflang}" lang="${lang.htmlLang}" data-lang-pick="${lang.code}"><span class="flag">${FLAGS[lang.flag]}</span><span class="lang-name">${lang.name}</span>${CHECK}</a>`
  }).join('')
  return `<div class="lang" data-lang-menu data-i18n-skip translate="no">
      <button type="button" class="lang-btn" aria-haspopup="menu" aria-expanded="false" aria-label="${label}: ${current.name}"><span class="flag">${FLAGS[current.flag]}</span><span class="lang-code">${current.code.toUpperCase()}</span>${CHEVRON}</button>
      <div class="lang-menu" role="menu" aria-label="${label}" hidden><p class="lang-menu-title">${label}</p>${items}</div>
    </div>`
}

function hreflangLinks(page) {
  if (!PAGE_SET.has(page) || page === '404' || !SITE_URL) return ''
  const links = LANGS.map((lang) => `<link rel="alternate" hreflang="${lang.hreflang}" href="${absolute(page, lang)}">`)
  links.push(`<link rel="alternate" hreflang="x-default" href="${absolute(page, BASE)}">`)
  return `\n${links.join('\n')}`
}

const addAfterCanonical = (html, extra) => (extra ? html.replace(/(<link rel="canonical"[^>]*>)/, `$1${extra}`) : html)

// ---- Dictionaries ----

const compiled = {}
for (const lang of OTHERS) {
  const table = readJson(`${lang.code}.json`, {})
  const dict = {}
  for (const [id, text] of Object.entries(table)) if (strings[id] !== undefined && typeof text === 'string' && text) dict[strings[id]] = text
  const pats = patterns.filter((p) => p[1] && p[1][lang.code]).map((p) => [p[0], p[1][lang.code]])
  compiled[lang.code] = { dict, pats, missing: new Set() }
}

// ---- Pages ----

const englishFiles = fs.readdirSync(dist).filter((name) => name.endsWith('.html'))
const pageOfFile = (name) => (name === 'index.html' ? '' : name.slice(0, -'.html'.length))
const runtimeScript = fs.readFileSync(path.join(dist, 'js', 'i18n.js'), 'utf8')
let written = 0

for (const lang of OTHERS) {
  const { dict, pats } = compiled[lang.code]
  const runtimeDict = {}
  for (const id of dynamic) if (strings[id] !== undefined && dict[strings[id]] !== undefined) runtimeDict[strings[id]] = dict[strings[id]]
  const payload = `window.FW_I18N=${JSON.stringify({ lang: lang.code, pages: PAGES.filter((p) => p !== '404'), patterns: pats, dict: runtimeDict })};\n`
  fs.mkdirSync(path.join(dist, 'i18n'), { recursive: true })
  fs.writeFileSync(path.join(dist, 'i18n', `${lang.code}.js`), payload)
  lang.runtime = `<script>window.FW_LANG=${JSON.stringify(lang.code)}</script>\n<script src="/i18n/${lang.code}.js?v=${hash(payload)}"></script>\n<script src="/js/i18n.js?v=${hash(runtimeScript)}"></script>\n`
}

for (const name of englishFiles) {
  const page = pageOfFile(name)
  const file = path.join(dist, name)
  const english = fs.readFileSync(file, 'utf8')
  if (!english.includes('<!--fw:lang-->') && name !== 'lab.html') console.warn(`i18n: ${name} has no language menu placeholder`)
  fs.writeFileSync(file, addAfterCanonical(english.replace('<!--fw:lang-->', menuHTML(page, BASE)), hreflangLinks(page)))
  if (!PAGE_SET.has(page)) continue

  for (const lang of OTHERS) {
    const { dict, missing } = compiled[lang.code]
    const { html } = walkPage(english, {
      text(key) {
        if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key]
        missing.add(key)
        return null
      },
      element(node, { attr, setAttr }) {
        if (node.tag === 'a') {
          const href = attr(node, 'href')
          if (href) setAttr(node, 'href', localHref(href, lang))
        }
      },
      jsonld(value, key) {
        if (key === 'inLanguage') return lang.htmlLang
        const isUrl = key === 'url' || key === 'item' || (key === '@id' && value.endsWith('#webpage'))
        if (isUrl && SITE_URL && value.startsWith(`${SITE_URL}/`)) {
          const [base, frag] = value.slice(SITE_URL.length).split('#')
          const local = localHref(base, lang)
          return `${SITE_URL}${local}${frag !== undefined ? `#${frag}` : ''}`
        }
        return value
      },
    })
    let out = html
      .replace(/<html lang="[^"]*"/, `<html lang="${lang.htmlLang}"`)
      .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${absolute(page, lang)}"`)
      .replace(/(<meta property="og:url" content=")[^"]*"/, `$1${absolute(page, lang)}"`)
      .replace(/(<meta property="og:locale" content=")[^"]*"/, `$1${lang.ogLocale}"`)
      .replace('<!--fw:lang-->', menuHTML(page, lang))
    out = addAfterCanonical(out, hreflangLinks(page))
    // The translation runtime goes in front of the page's own scripts, so it sees everything they write.
    const body = out.indexOf('<body')
    const firstScript = out.indexOf('<script src=', body)
    const at = firstScript > -1 ? firstScript : out.lastIndexOf('</body>')
    out = out.slice(0, at) + lang.runtime + out.slice(at)
    const target = path.join(dist, lang.code, name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, out)
    written += 1
  }
}

// ---- Sitemap: every language, with hreflang alternates ----

const sitemapFile = path.join(dist, 'sitemap.xml')
if (fs.existsSync(sitemapFile) && SITE_URL) {
  const xml = fs.readFileSync(sitemapFile, 'utf8')
  const entries = [...xml.matchAll(/<url>\s*<loc>([^<]*)<\/loc>\s*(?:<lastmod>([^<]*)<\/lastmod>)?\s*<\/url>/g)]
  const urls = []
  for (const [, loc, lastmod] of entries) {
    const page = loc.slice(SITE_URL.length).replace(/^\//, '')
    const mod = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''
    if (!PAGE_SET.has(page)) {
      urls.push(`  <url>\n    <loc>${loc}</loc>${mod}\n  </url>`)
      continue
    }
    const alternates = LANGS.map((l) => `\n    <xhtml:link rel="alternate" hreflang="${l.hreflang}" href="${absolute(page, l)}"/>`).join('') + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${absolute(page, BASE)}"/>`
    for (const lang of LANGS) urls.push(`  <url>\n    <loc>${absolute(page, lang)}</loc>${mod}${alternates}\n  </url>`)
  }
  fs.writeFileSync(sitemapFile, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`)
}

const report = OTHERS.map((lang) => `${lang.code} ${compiled[lang.code].missing.size} missing`).join(', ')
console.log(`i18n: ${written} translated pages written (${report})`)
if (process.env.I18N_MISSING) {
  for (const lang of OTHERS) for (const key of compiled[lang.code].missing) console.log(`${lang.code}\t${key}`)
}
