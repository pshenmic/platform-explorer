const { readFileSync } = require('fs')
const MiniSearch = require('minisearch')
const { PLATFORM_DOCS_INDEX_PATH, PLATFORM_DOCS_BASE_URL } = require('./constants')

class PlatformDocs {
  constructor (file = PLATFORM_DOCS_INDEX_PATH) {
    this.file = file
    this.index = null
    this.version = null
  }

  search (query) {
    if (!this.index) {
      const { version, index } = JSON.parse(readFileSync(this.file, 'utf8'))
      this.index = MiniSearch.loadJS(index, { fields: ['title', 'text'] })
      this.version = version
    }

    // Prefer the topic overview to protocol tables that repeat the topic in every heading.
    const topic = query.toLowerCase().replace(/ overview$/, '')
    const matches = this.index.search(query, {
      boost: { title: 3 },
      boostDocument: (_, term, { path, title }) => {
        const heading = title.toLowerCase().replace(/ \/ overview$/, '')
        return path.startsWith('docs/explanations/') && heading === topic ? 3 : 1
      }
    })

    return matches.slice(0, 3).map(({ title, text, path, line }) => ({
      version: this.version,
      title,
      text,
      url: `${PLATFORM_DOCS_BASE_URL}/blob/${this.version}/${path}?plain=1#L${line}`
    }))
  }
}

module.exports = PlatformDocs
