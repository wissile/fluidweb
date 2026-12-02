// Translates the text that scripts put on a translated page (/es/, /pt/, /fr/).
// The page itself is translated when the site is built (tools/build-i18n.js). The builder, the
// quote summary, the contact form and the other scripts write English text into the page as you
// use them; this file watches for that text and swaps it for the translation, using the same
// keys as the build: whitespace collapsed, numbers as {0}, {1}..., inline tags as <0>...</0>.
//
// Loaded only on translated pages, right after /i18n/<lang>.js, which sets
// window.FW_I18N = { lang, dict, patterns, pages }.
;(function () {
  'use strict'
  var data = window.FW_I18N
  if (!data || !data.dict) return
  var dict = data.dict
  var collect = Boolean(data.collect)
  var missing = (window.__fwMissing = window.__fwMissing || {})
  var patterns = (data.patterns || []).map(function (p) {
    return [new RegExp(p[0]), p[1]]
  })
  var lang = data.lang
  var pages = data.pages || []

  var NUMBER = /\$?\d+(?:,\d{3})*(?:\.\d+)?%?/g
  var LETTER = /\p{L}/u
  var INLINE = /^(A|ABBR|B|BDI|BDO|CITE|CODE|DATA|DFN|EM|I|KBD|MARK|Q|S|SAMP|SMALL|SPAN|STRONG|SUB|SUP|TIME|U|VAR)$/
  var OPAQUE = /^(BR|WBR|IMG|SVG|INPUT|PICTURE|CANVAS|VIDEO|AUDIO|IFRAME|svg)$/
  var SKIP = /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|svg|SVG|NOSCRIPT)$/
  var ATTRS = ['title', 'aria-label', 'placeholder', 'alt']

  var has = Object.prototype.hasOwnProperty
  // Collect mode (tools/i18n-extract.js): only text a script wrote is recorded, not the page's own.
  var fresh = typeof WeakSet === 'function' ? new WeakSet() : null
  var recording = true
  function markFresh(n) {
    if (!collect || !fresh) return
    fresh.add(n)
    if (n.nodeType === 1) {
      var w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
      var t
      while ((t = w.nextNode())) fresh.add(t)
    }
  }
  function anyFresh(list) {
    for (var i = 0; i < list.length; i++) {
      var n = list[i]
      if (fresh.has(n)) return true
      if (n.nodeType === 1 && anyFresh(n.childNodes)) return true
    }
    return false
  }
  function fill(text, numbers) {
    return text.replace(/\{(\d+)\}/g, function (slot, i) {
      return numbers[+i] !== undefined ? numbers[+i] : slot
    })
  }

  function lookup(key) {
    if (has.call(dict, key)) return dict[key]
    for (var i = 0; i < patterns.length; i++) {
      var m = key.match(patterns[i][0])
      if (m) {
        return patterns[i][1].replace(/\$(\d)/g, function (_, n) {
          var part = m[+n] || ''
          return has.call(dict, part) ? dict[part] : part
        })
      }
    }
    if (collect && recording && !/^\s*$/.test(key)) missing[key] = (missing[key] || 0) + 1
    return null
  }

  // Plain text (attributes, a lone text node). Returns null when there is nothing to change.
  function translateText(text) {
    if (!text || !LETTER.test(text)) return null
    var numbers = []
    var key = text
      .replace(/\s+/g, ' ')
      .trim()
      .replace(NUMBER, function (m) {
        return '{' + (numbers.push(m) - 1) + '}'
      })
    var out = lookup(key)
    if (out === null) return null
    var lead = text.match(/^\s*/)[0]
    var tail = text.match(/\s*$/)[0]
    return lead + fill(out, numbers) + tail
  }

  function skipped(el) {
    return SKIP.test(el.nodeName) || el.getAttribute('translate') === 'no' || el.hasAttribute('data-i18n-skip') || el.classList.contains('notranslate')
  }
  function isInline(n) {
    if (n.nodeType === 3 || n.nodeType === 8) return true
    if (n.nodeType !== 1) return false
    return (INLINE.test(n.nodeName) || OPAQUE.test(n.nodeName)) && !skipped(n)
  }
  function letterless(n) {
    if (n.nodeType !== 1 || OPAQUE.test(n.nodeName)) return false
    for (var c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3 && LETTER.test(c.data)) return false
      if (c.nodeType === 1 && !OPAQUE.test(c.nodeName) && !letterless(c)) return false
    }
    return true
  }
  function isOpaque(n) {
    return n.nodeType === 8 || (n.nodeType === 1 && (OPAQUE.test(n.nodeName) || letterless(n)))
  }
  function isBlank(n) {
    return n.nodeType === 8 || (n.nodeType === 3 && !/\S/.test(n.data))
  }
  function inlineOnly(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i]
      if (!isInline(n)) return false
      if (n.nodeType === 1 && !OPAQUE.test(n.nodeName) && !inlineOnly(n.childNodes)) return false
    }
    return true
  }

  function translateAttrs(el) {
    if (collect) recording = !!(fresh && fresh.has(el))
    for (var i = 0; i < ATTRS.length; i++) {
      var v = el.getAttribute(ATTRS[i])
      if (v) {
        var out = translateText(v)
        if (out !== null && out !== v) el.setAttribute(ATTRS[i], out)
      }
    }
    if (el.nodeName === 'A') prefixLink(el)
  }

  // Links to pages that exist in this language stay in this language.
  function prefixLink(a) {
    var href = a.getAttribute('href')
    if (!href || href.charAt(0) !== '/' || href.charAt(1) === '/') return
    var m = href.match(/^\/([^?#]*)([?#].*)?$/)
    if (!m || m[1].split('/')[0] === lang) return
    if (pages.indexOf(m[1]) === -1) return
    var next = '/' + lang + '/' + m[1] + (m[2] || '')
    if (next !== href) a.setAttribute('href', next)
  }

  // Translate a run of inline nodes (start..end inclusive) inside parent.
  function translateRun(parent, run) {
    var map = []
    var numbers = []
    var text = ''
    ;(function rec(list) {
      for (var i = 0; i < list.length; i++) {
        var n = list[i]
        if (n.nodeType === 3) text += n.data.replace(/[{}]/g, '')
        else if (isOpaque(n)) text += '<' + (map.push(n) - 1) + '/>'
        else if (n.nodeType === 1) {
          var k = map.push(n) - 1
          text += '<' + k + '>'
          rec(n.childNodes)
          text += '</' + k + '>'
        }
      }
    })(run)
    var key = text
      .split(/(<\/?\d+\/?>)/)
      .map(function (part, i) {
        return i % 2 ? part : part.replace(NUMBER, function (m) {
          return '{' + (numbers.push(m) - 1) + '}'
        })
      })
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    if (!LETTER.test(key.replace(/<\/?\d+\/?>/g, ''))) return
    if (collect) recording = !!(fresh && anyFresh(run))
    var out = lookup(key)
    if (out === null) return
    out = fill(out, numbers)
    var first = run[0].nodeType === 3 ? run[0].data.match(/^\s*/)[0] : ''
    var last = run[run.length - 1]
    var tail = last.nodeType === 3 ? last.data.match(/\s*$/)[0] : ''
    if (!map.length) {
      // A single text node: change it in place, so scripts holding it keep working.
      if (run.length === 1) {
        var value = first + out + tail
        if (run[0].data !== value) run[0].data = value
        return
      }
    }
    // Rebuild the run, reusing the original elements so scripts that hold them keep working.
    var frag = document.createDocumentFragment()
    var stack = [frag]
    var re = /<(\/?)(\d+)(\/?)>/g
    var pos = 0
    var m
    var used = []
    var top = function () {
      return stack[stack.length - 1]
    }
    if (first) frag.appendChild(document.createTextNode(first))
    while ((m = re.exec(out))) {
      if (m.index > pos) top().appendChild(document.createTextNode(out.slice(pos, m.index)))
      pos = re.lastIndex
      var node = map[+m[2]]
      if (!node || (used.indexOf(node) !== -1 && !m[1])) continue
      if (m[3]) {
        used.push(node)
        top().appendChild(node)
      } else if (m[1]) {
        if (stack.length > 1) stack.pop()
      } else {
        used.push(node)
        while (node.firstChild) node.removeChild(node.firstChild)
        top().appendChild(node)
        stack.push(node)
      }
    }
    if (pos < out.length) top().appendChild(document.createTextNode(out.slice(pos)))
    if (tail) frag.appendChild(document.createTextNode(tail))
    var anchor = last.nextSibling
    for (var i = 0; i < run.length; i++) if (run[i].parentNode === parent && used.indexOf(run[i]) === -1) parent.removeChild(run[i])
    parent.insertBefore(frag, anchor && anchor.parentNode === parent ? anchor : null)
  }

  function visit(el) {
    if (el.nodeType !== 1 || skipped(el)) return
    translateAttrs(el)
    visitChildren(el)
  }

  function visitChildren(el) {
    var kids = Array.prototype.slice.call(el.childNodes)
    if (!kids.length) return
    if (inlineOnly(kids)) {
      var start = 0
      var end = kids.length - 1
      while (start <= end && (isBlank(kids[start]) || isOpaque(kids[start]))) start++
      while (end >= start && (isBlank(kids[end]) || isOpaque(kids[end]))) end--
      if (start > end) {
        kids.forEach(visit)
        return
      }
      var middle = kids.slice(start, end + 1)
      var direct = middle.some(function (n) {
        return n.nodeType === 3 && /\S/.test(n.data)
      })
      if (!direct) {
        kids.forEach(visit)
        return
      }
      middle.forEach(function attrs(n) {
        if (n.nodeType === 1) {
          translateAttrs(n)
          if (!OPAQUE.test(n.nodeName)) Array.prototype.forEach.call(n.childNodes, attrs)
        }
      })
      translateRun(el, middle)
      return
    }
    for (var i = 0; i < kids.length; i++) {
      var n = kids[i]
      if (n.nodeType === 3) {
        if (/\S/.test(n.data)) translateRun(el, [n])
      } else visit(n)
    }
  }

  // The closest element whose words form a whole (a paragraph, a button, a list item).
  function blockOf(node) {
    var el = node.nodeType === 1 ? node : node.parentNode
    while (el && el.nodeType === 1 && isInline(el) && el.parentNode && el.parentNode.nodeType === 1) el = el.parentNode
    return el && el.nodeType === 1 ? el : null
  }

  function inSkipped(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentNode) if (skipped(e)) return true
    return false
  }

  var observer
  function run(records) {
    var targets = []
    if (collect) {
      for (var f = 0; f < records.length; f++) {
        var rec = records[f]
        if (rec.type === 'childList') Array.prototype.forEach.call(rec.addedNodes, markFresh)
        else markFresh(rec.target)
      }
    }
    for (var i = 0; i < records.length; i++) {
      var r = records[i]
      if (r.type === 'attributes') {
        var el = r.target
        var name = r.attributeName
        if (name === 'href') {
          if (el.nodeName === 'A') prefixLink(el)
          continue
        }
        var v = el.getAttribute(name)
        recording = true
        var out = v && translateText(v)
        if (out && out !== v) el.setAttribute(name, out)
        continue
      }
      if (r.type === 'characterData' && !LETTER.test(r.target.data)) continue
      var block = blockOf(r.target)
      if (block && targets.indexOf(block) === -1) targets.push(block)
    }
    for (var j = 0; j < targets.length; j++) {
      var t = targets[j]
      if (!t.isConnected || inSkipped(t)) continue
      // A parent already in the list covers this one.
      var covered = false
      for (var k = 0; k < targets.length; k++) if (k !== j && targets[k] !== t && targets[k].contains(t)) covered = true
      if (!covered) visit(t)
    }
    // Our own changes are not new work.
    if (observer) observer.takeRecords()
  }

  observer = new MutationObserver(run)
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS.concat('href'),
  })

  // Text that a script put on the page before this file ran.
  if (document.body && !collect) visit(document.body)

  // For scripts that build text outside the page (share text, document titles).
  window.FWi18n = { lang: lang, t: function (text) { var out = translateText(text); return out === null ? text : out }, visit: visit }
})()
