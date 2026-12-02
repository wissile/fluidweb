// Shared by the translation build (tools/build-i18n.js), the string extractor (tools/i18n-extract.js)
// and, in a browser-safe copy, js/i18n.js.
//
// A translation dictionary maps English text to translated text. Keys are normalized: whitespace is
// collapsed and every number (prices such as $1,450, counts, years) becomes a numbered slot {0}, {1}...
// so "A 5-page website costs $2,450" and the same sentence with other numbers share one entry, and
// the translation puts the real numbers back where its slots are.

const NUMBER = /\$?\d+(?:,\d{3})*(?:\.\d+)?%?/g

function normalize(text) {
  const numbers = []
  const key = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(NUMBER, (match) => `{${numbers.push(match) - 1}}`)
  return { key, numbers }
}

const hasLetters = (text) => /\p{L}/u.test(text)

// Translate one piece of text, keeping its leading and trailing whitespace. Returns null when the
// dictionary has no entry (the caller keeps the English).
function translate(text, dict, patterns = []) {
  if (!hasLetters(text)) return null
  const lead = text.match(/^\s*/)[0]
  const tail = text.match(/\s*$/)[0]
  const { key, numbers } = normalize(text)
  let out = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : null
  if (out === null) {
    // Formula strings such as "Increase {thing}": the pattern's captured part is translated on its own.
    for (const [source, target] of patterns) {
      const match = key.match(source)
      if (!match) continue
      out = target.replace(/\$(\d)/g, (_, i) => {
        const part = match[Number(i)]
        const inner = Object.prototype.hasOwnProperty.call(dict, part) ? dict[part] : part
        return inner
      })
      break
    }
  }
  if (out === null) return null
  out = out.replace(/\{(\d+)\}/g, (slot, i) => (numbers[Number(i)] !== undefined ? numbers[Number(i)] : slot))
  return lead + out + tail
}

const compilePatterns = (list = []) => list.map(([source, target]) => [new RegExp(source), target])

module.exports = { normalize, translate, hasLetters, compilePatterns, NUMBER }
