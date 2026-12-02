// Lists every sentence that needs a translation, after `npm run build`:
//   node tools/i18n-extract.js            update tools/i18n/strings.json and dynamic.json
//   node tools/i18n-extract.js --todo es  print the sentences es.json does not translate yet
//
// Text on the pages comes from the built English pages in dist/. Text that scripts write (the
// builder, the forms) is recorded by a browser run of the site with the translation runtime in
// collect mode; those keys are kept in tools/i18n/collected.json.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { walkPage } = require('./i18n-html.js')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')
const dir = path.join(__dirname, 'i18n')
const config = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'))
const read = (name, fallback) => (fs.existsSync(path.join(dir, name)) ? JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) : fallback)
const idOf = (key) => `s${crypto.createHash('sha1').update(key).digest('hex').slice(0, 7)}`

const todo = process.argv.indexOf('--todo')
if (todo > -1) {
  const lang = process.argv[todo + 1]
  const strings = read('strings.json', {})
  const done = read(`${lang}.json`, {})
  const limit = Number(process.argv[todo + 2] || 1e9)
  const rest = Object.entries(strings).filter(([id]) => !done[id])
  console.log(JSON.stringify(Object.fromEntries(rest.slice(0, limit)), null, 1))
  console.error(`${rest.length} left for ${lang}`)
  process.exit(0)
}

const keys = new Map()
const add = (key) => {
  if (!keys.has(key)) keys.set(key, idOf(key))
}
for (const page of config.translatedPages) {
  const file = path.join(dist, `${page === '' ? 'index' : page}.html`)
  walkPage(fs.readFileSync(file, 'utf8'), {
    text(key) {
      add(key)
      return null
    },
  })
}
const collected = read('collected.json', [])
for (const key of collected) add(key)

const strings = {}
for (const [key, id] of keys) strings[id] = key
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'strings.json'), `${JSON.stringify(strings, null, 1)}\n`)
// The browser gets only the text that scripts write: the crawl records text nodes a script added or
// changed, not the page's own text (that is translated in the built page).
// Sentences that appear whole in a script are added too, for the screens the crawl did not reach.
const sources = [...fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js') && f !== 'i18n.js').map((f) => path.join(root, 'js', f)), path.join(root, 'src', 'worker.js')]
  .map((file) => fs.readFileSync(file, 'utf8'))
  .join('\n')
  .replace(/\\'/g, "'")
const inScripts = [...keys.keys()].filter((key) => key.split(/\{\d+\}|<\/?\d+\/?>/).map((part) => part.trim()).filter((part) => part.length >= 3).every((part) => sources.includes(part)))
const scripted = [...new Set([...collected, ...inScripts])]
fs.writeFileSync(path.join(dir, 'dynamic.json'), `${JSON.stringify(scripted.map(idOf))}\n`)
console.log(`${keys.size} sentences, ${scripted.length} written by scripts`)
