const searchDocs = {
  description: 'Look up Dash Platform definitions, protocol rules, DAPI methods, limits and consensus errors in the stable documentation. Use concise English terms, an exact method name or an error code.',
  properties: { query: { type: 'string', minLength: 1, maxLength: 200 } },
  required: ['query'],
  deps: ['platformDocs'],
  dataAccess: false,

  handler: ({ platformDocs }, { query }) => {
    const { maxLength } = searchDocs.properties.query
    if (typeof query !== 'string' || !query.trim() || query.length > maxLength) {
      throw new Error(`Use 1-${maxLength} characters of English search terms`)
    }

    try {
      return platformDocs.search(query.trim())
    } catch {
      throw new Error('Platform documentation is unavailable. Do not guess or retry.')
    }
  }
}

// Parallel and follow-up calls share the same limits for one question.
class DocsContext {
  constructor () {
    this.calls = 0
    this.remainingBytes = 7500
    this.sources = []
  }

  get exhausted () {
    return this.calls >= 2 || this.remainingBytes < 2
  }

  reserve () {
    if (this.exhausted) {
      throw new Error('Documentation search limit reached')
    }

    this.calls++
    // Reserve the JSON brackets before parallel searches start.
    this.remainingBytes -= 2
  }

  excerpts (matches) {
    const items = []

    for (const { version, title, text, url } of matches) {
      if (this.sources.some(source => source.url === url)) {
        continue
      }

      const ref = `D${this.sources.length + 1}`
      const item = JSON.stringify({ ref, version, title, text })
      const bytes = Buffer.byteLength(item) + (items.length ? 1 : 0)

      if (bytes > this.remainingBytes) {
        continue
      }

      this.remainingBytes -= bytes
      items.push(item)
      this.sources.push({ version, url, title })
    }

    return `[${items.join(',')}]`
  }

  cite (answer) {
    if (!this.calls) {
      return answer
    }

    // Links come from this request's release, never from client-supplied history.
    // Each source is linked once at its first marker, labelled with its title.
    const link = ({ title, url }) => `[${title}](${url})`
    const linked = new Set()
    let cited = false
    const text = answer.replace(/\[D(\d+)\]/g, (_, id) => {
      const source = this.sources[id - 1]

      if (!source) {
        return ''
      }

      cited = true
      if (linked.has(id)) {
        return ''
      }
      linked.add(id)
      return link(source)
    }).replace(/ +([.,;:!?])/g, '$1')

    return cited || !this.sources.length ? text : `${text}\n\n${link(this.sources[0])}`
  }
}

module.exports = { searchDocs, DocsContext }
