// A small HTML reader and writer for the translation build. The site's pages come from our own
// generator, so the markup is regular; this keeps every byte it does not translate exactly as it was.
//
// walkPage(html, handlers) finds the translatable text of a page and lets the caller look up or
// replace it. Text is grouped the way a translator needs it: a paragraph that contains a link or
// <strong> is one entry, with the inline tags written as numbered markers:
//   "Hi, I'm Wissile. I build websites and apps, <0>block by block</0>."
// so the translation can move the marked words where its grammar needs them.

const { normalize, hasLetters, NUMBER } = require('./i18n-lib.js')

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const RAW = new Set(['script', 'style', 'textarea'])
// Elements that sit inside a sentence. Their words are part of the surrounding text.
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'dfn', 'em', 'i', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var'])
// Inline elements without translatable words of their own: kept as <n/> markers.
const OPAQUE = new Set(['br', 'wbr', 'img', 'svg', 'input', 'picture', 'canvas', 'video', 'audio', 'iframe'])
const TEXT_ATTRS = ['alt', 'title', 'aria-label', 'placeholder', 'data-i18n-text']
const META_NAMES = new Set(['description', 'twitter:title', 'twitter:description', 'twitter:image:alt', 'og:title', 'og:description', 'og:image:alt'])
const JSONLD_TEXT = new Set(['name', 'description', 'headline', 'text', 'serviceType', 'jobTitle', 'alternativeHeadline', 'abstract', 'about', 'knowsAbout', 'category'])

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rarr: '→', larr: '←', middot: '·', mdash: '—', ndash: '–', hellip: '…', copy: '©', times: '×' }
const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name) => {
    if (name[0] === '#') return String.fromCodePoint(name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10))
    return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : match
  })
const encodeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const encodeAttr = (text) => encodeText(text).replace(/"/g, '&quot;')

// ---- Reading ----

const TOKEN = /<!--[\s\S]*?-->|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function parseAttrs(source) {
  const attrs = []
  let match
  ATTR.lastIndex = 0
  while ((match = ATTR.exec(source))) {
    const raw = match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : match[4]
    attrs.push({ name: match[1].toLowerCase(), value: raw === undefined ? null : decode(raw) })
  }
  return attrs
}

function parse(html) {
  const root = { type: 'root', children: [] }
  const stack = [root]
  let last = 0
  let match
  TOKEN.lastIndex = 0
  const text = (raw) => raw && stack[stack.length - 1].children.push({ type: 'text', raw })
  while ((match = TOKEN.exec(html))) {
    text(html.slice(last, match.index))
    last = TOKEN.lastIndex
    const parent = stack[stack.length - 1]
    if (match[0][1] === '!') {
      parent.children.push({ type: 'raw', raw: match[0] })
    } else if (match[1]) {
      const tag = match[1].toLowerCase()
      let i = stack.length - 1
      while (i > 0 && stack[i].tag !== tag) i -= 1
      if (i > 0) {
        stack[i].closeRaw = match[0]
        stack.length = i
      } else parent.children.push({ type: 'raw', raw: match[0] })
    } else {
      const tag = match[2].toLowerCase()
      const node = { type: 'el', tag, openRaw: match[0], attrs: parseAttrs(match[3]), selfClose: Boolean(match[4]), children: [], closeRaw: '' }
      parent.children.push(node)
      if (RAW.has(tag)) {
        const end = html.toLowerCase().indexOf(`</${tag}`, TOKEN.lastIndex)
        const stop = end < 0 ? html.length : end
        node.content = html.slice(TOKEN.lastIndex, stop)
        const close = end < 0 ? '' : html.slice(stop).match(/^<\/[^>]*>/)[0]
        node.closeRaw = close
        TOKEN.lastIndex = stop + close.length
        last = TOKEN.lastIndex
      } else if (!VOID.has(tag) && !node.selfClose) stack.push(node)
    }
  }
  text(html.slice(last))
  return root
}

// ---- Writing ----

function openTag(node) {
  if (!node.changed) return node.openRaw
  const attrs = node.attrs.map((a) => (a.value === null ? ` ${a.name}` : ` ${a.name}="${encodeAttr(a.value)}"`)).join('')
  return `<${node.tag}${attrs}${node.selfClose ? ' /' : ''}>`
}

function serialize(node) {
  if (node.type === 'text' || node.type === 'raw') return node.raw
  if (node.type === 'root') return node.children.map(serialize).join('')
  if (node.content !== undefined) return openTag(node) + node.content + node.closeRaw
  return openTag(node) + node.children.map(serialize).join('') + node.closeRaw
}

const attr = (node, name) => {
  const found = node.attrs && node.attrs.find((a) => a.name === name)
  return found ? found.value : null
}
function setAttr(node, name, value) {
  const found = node.attrs.find((a) => a.name === name)
  if (found) {
    if (found.value === value) return
    found.value = value
  } else node.attrs.push({ name, value })
  node.changed = true
}

// ---- Finding the text ----

const isSkipped = (node) =>
  node.type === 'el' && (attr(node, 'translate') === 'no' || attr(node, 'data-i18n-skip') !== null || /(^|\s)notranslate(\s|$)/.test(attr(node, 'class') || ''))
const isInline = (node) => node.type === 'text' || node.type === 'raw' || (node.type === 'el' && (INLINE.has(node.tag) || OPAQUE.has(node.tag)) && !isSkipped(node))
const letterless = (node) => node.type === 'el' && !OPAQUE.has(node.tag) && node.children.every((n) => n.type === 'raw' || (n.type === 'text' && !hasLetters(decode(n.raw))) || letterless(n) || (n.type === 'el' && OPAQUE.has(n.tag)))
// Opaque: kept whole as an <n/> marker. Includes inline elements without letters, such as an icon wrapper or <strong>$1,450</strong>.
const isOpaque = (node) => node.type === 'raw' || (node.type === 'el' && (OPAQUE.has(node.tag) || letterless(node)))
const isBlank = (node) => node.type === 'text' && !/\S/.test(decode(node.raw))
const inlineOnly = (nodes) => nodes.every((n) => isInline(n) && (n.type !== 'el' || OPAQUE.has(n.tag) || inlineOnly(n.children)))

// A run of inline nodes becomes one key. Opaque nodes become <n/>, other elements <n>...</n>.
function buildKey(nodes) {
  const map = []
  let text = ''
  const rec = (list) => {
    for (const n of list) {
      if (n.type === 'text') text += decode(n.raw).replace(/[{}]/g, '')
      else if (isOpaque(n)) text += `<${map.push(n) - 1}/>`
      else {
        const i = map.push(n) - 1
        text += `<${i}>`
        rec(n.children)
        text += `</${i}>`
      }
    }
  }
  rec(nodes)
  // Numbers become {0}, {1}... in reading order; the digits inside the <n> markers stay as they are.
  const numbers = []
  const out = text
    .split(/(<\/?\d+\/?>)/)
    .map((part, i) => (i % 2 ? part : part.replace(NUMBER, (m) => `{${numbers.push(m) - 1}}`)))
    .join('')
  return { key: out.replace(/\s+/g, ' ').trim(), numbers, map }
}

// Rebuild nodes from a translated string with <n>, </n>, <n/> markers and {n} numbers.
function buildNodes(translation, numbers, map) {
  const withNumbers = translation.replace(/\{(\d+)\}/g, (slot, i) => (numbers[Number(i)] !== undefined ? numbers[Number(i)] : slot))
  const root = []
  const stack = [{ children: root }]
  const re = /<(\/?)(\d+)(\/?)>/g
  let last = 0
  let match
  const pushText = (t) => t && stack[stack.length - 1].children.push({ type: 'text', raw: encodeText(t) })
  while ((match = re.exec(withNumbers))) {
    pushText(withNumbers.slice(last, match.index))
    last = re.lastIndex
    const original = map[Number(match[2])]
    if (!original) continue
    if (match[3]) stack[stack.length - 1].children.push(original)
    else if (match[1]) {
      if (stack.length > 1) stack.pop()
    } else {
      const copy = { ...original, children: [] }
      stack[stack.length - 1].children.push(copy)
      stack.push(copy)
    }
  }
  pushText(withNumbers.slice(last))
  return root
}

// handlers.text(key, kind) returns the translation of a key (or null to keep it); kind is
// 'html' for a key with <n> markers, 'text' otherwise. handlers.attr / handlers.jsonld are optional.
function walkPage(html, handlers) {
  const tree = parse(html)
  const lookup = (key, kind) => (hasLetters(key.replace(/<\/?\d+\/?>/g, '')) ? handlers.text(key, kind) : null)

  const translateAttrs = (node) => {
    for (const name of TEXT_ATTRS) {
      const value = attr(node, name)
      if (!value || !hasLetters(value)) continue
      const { key, numbers } = normalize(value)
      const out = lookup(key, 'attr')
      if (out !== null && out !== undefined) setAttr(node, name, out.replace(/\{(\d+)\}/g, (s, i) => (numbers[i] !== undefined ? numbers[i] : s)))
    }
    if (node.tag === 'meta') {
      const name = attr(node, 'name') || attr(node, 'property')
      const content = attr(node, 'content')
      if (name && META_NAMES.has(name) && content) {
        const { key, numbers } = normalize(content)
        const out = lookup(key, 'attr')
        if (out !== null && out !== undefined) setAttr(node, 'content', out.replace(/\{(\d+)\}/g, (s, i) => (numbers[i] !== undefined ? numbers[i] : s)))
      }
    }
    if (handlers.element) handlers.element(node, { attr, setAttr })
  }

  const translateJsonLd = (node) => {
    let data
    try {
      data = JSON.parse(node.content)
    } catch {
      return
    }
    const rec = (value, key) => {
      if (Array.isArray(value)) return value.map((v) => rec(v, key))
      if (value && typeof value === 'object') {
        for (const k of Object.keys(value)) value[k] = rec(value[k], k)
        return value
      }
      if (typeof value === 'string' && JSONLD_TEXT.has(key) && hasLetters(value)) {
        const { key: k, numbers } = normalize(value)
        const out = lookup(k, 'attr')
        if (out !== null && out !== undefined) return out.replace(/\{(\d+)\}/g, (s, i) => (numbers[i] !== undefined ? numbers[i] : s))
      }
      if (typeof value === 'string' && handlers.jsonld) return handlers.jsonld(value, key)
      return value
    }
    rec(data, '')
    node.content = JSON.stringify(data)
  }

  // Translate one run of inline nodes in place (inside parent.children from start to end inclusive).
  const translateRun = (parent, start, end) => {
    const run = parent.children.slice(start, end + 1)
    run.forEach(function attrsDeep(n) {
      if (n.type === 'el') {
        translateAttrs(n)
        if (!OPAQUE.has(n.tag)) n.children.forEach(attrsDeep)
      }
    })
    const { key, numbers, map } = buildKey(run)
    if (!key) return
    const kind = map.length ? 'html' : 'text'
    const out = lookup(key, kind)
    if (out === null || out === undefined) return
    const first = run[0].type === 'text' ? decode(run[0].raw).match(/^\s*/)[0] : ''
    const lastNode = run[run.length - 1]
    const tail = lastNode.type === 'text' ? decode(lastNode.raw).match(/\s*$/)[0] : ''
    const nodes = buildNodes(out, numbers, map)
    if (first) nodes.unshift({ type: 'text', raw: first })
    if (tail) nodes.push({ type: 'text', raw: tail })
    parent.children.splice(start, end - start + 1, ...nodes)
  }

  const visit = (node) => {
    if (node.type !== 'el' && node.type !== 'root') return
    if (isSkipped(node)) return
    if (node.type === 'el') {
      translateAttrs(node)
      if (node.tag === 'script') {
        if (attr(node, 'type') === 'application/ld+json') translateJsonLd(node)
        return
      }
      if (RAW.has(node.tag) || node.tag === 'svg' || node.tag === 'code' || node.tag === 'pre') return
    }
    visitChildren(node)
  }

  const visitChildren = (node) => {
    const kids = node.children
    if (node.type === 'el' && inlineOnly(kids)) {
      let start = 0
      let end = kids.length - 1
      while (start <= end && (isBlank(kids[start]) || isOpaque(kids[start]))) start += 1
      while (end >= start && (isBlank(kids[end]) || isOpaque(kids[end]))) end -= 1
      if (start > end) {
        kids.forEach(visit)
        return
      }
      const middle = kids.slice(start, end + 1)
      const directText = middle.some((n) => n.type === 'text' && /\S/.test(decode(n.raw)))
      if (!directText) {
        // Only elements (a row of links, or one wrapper): each is translated on its own.
        kids.forEach(visit)
        return
      }
      translateRun(node, start, end)
      return
    }
    // Mixed content: text beside block elements is translated piece by piece.
    for (const n of [...kids]) {
      if (n.type === 'text') {
        if (/\S/.test(decode(n.raw))) translateRun(node, kids.indexOf(n), kids.indexOf(n))
      } else visit(n)
    }
  }

  visit(tree)
  return { tree, html: serialize(tree) }
}

module.exports = { parse, serialize, walkPage, attr, setAttr, decode, encodeText, encodeAttr }
