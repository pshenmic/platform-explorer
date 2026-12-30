// Explorer links carry a {{BASE_URL}} placeholder: the API does not know the
// frontend origin, the client substitutes it before rendering.
const HASH = /^[A-Fa-f0-9]{64}$/
const IDENTIFIER = /^[A-Za-z0-9]{43,44}$/
const ADDRESS = /^(?:(?:dash|tdash)1[a-z0-9]{20,}|[1-9A-HJ-NP-Za-km-z]{26,35})$/

const KINDS = {
  block: { path: 'block', key: HASH },
  transaction: { path: 'transaction', key: HASH },
  identity: { path: 'identity', key: IDENTIFIER },
  contract: { path: 'dataContract', key: IDENTIFIER },
  document: { path: 'document', key: IDENTIFIER },
  token: { path: 'token', key: IDENTIFIER },
  address: { path: 'platformAddress', key: ADDRESS },
  validator: { path: 'validator', key: HASH }
}

module.exports = {
  description: 'Build a Markdown link to an explorer object. Returns [label]({{BASE_URL}}/path/key) — embed it verbatim in the answer and keep the {{BASE_URL}} placeholder intact; the frontend resolves it. Never build explorer URLs yourself. block/transaction/validator take a 64-char hash (look up a block hash by height first); identity/contract/document/token take a base58 identifier; address takes a bech32m or base58 address.',
  properties: {
    kind: { type: 'string', enum: Object.keys(KINDS) },
    key: { type: 'string', description: 'hash, base58 identifier or address of the object' },
    label: { type: 'string', description: 'optional link text, defaults to the key; at most 100 chars, no brackets' }
  },
  required: ['kind', 'key'],
  dataAccess: false,

  handler: async (_, { kind, key, label }) => {
    const spec = KINDS[kind]
    if (!spec) throw new Error(`kind must be one of: ${Object.keys(KINDS).join(', ')}`)
    if (typeof key !== 'string' || !spec.key.test(key)) throw new Error(`key must be a valid ${kind} identifier`)
    if (label != null && (typeof label !== 'string' || label.length > 100 || /[[\]()\n]/.test(label))) {
      throw new Error('label must be at most 100 chars without brackets or newlines')
    }

    return `[${label ?? key}]({{BASE_URL}}/${spec.path}/${key})`
  }
}
