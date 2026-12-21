const { describe, it } = require('node:test')
const assert = require('node:assert').strict
const { mkdtemp, rm, writeFile, readFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { zipSync, strToU8 } = require('fflate')
const PlatformDocs = require('../../src/platformDocs')

const release = { tag_name: 'v5.1.0', draft: false, prerelease: false }

const tempIndex = async (context) => {
  const dir = await mkdtemp(join(tmpdir(), 'platform-docs-'))
  context.after(() => rm(dir, { recursive: true, force: true }))

  return join(dir, 'index.json')
}

const buildDocs = async (context) => {
  const { downloadDocs } = await import('../../scripts/download-platform-docs.mjs')
  const file = await tempIndex(context)
  const zip = zipSync({
    'docs-platform-5.1.0/LICENSE': strToU8('MIT License'),
    'docs-platform-5.1.0/docs/tutorials/create.md': strToU8('# Tutorial\nExcludedTutorial'),
    'docs-platform-5.1.0/docs/explanations/shielded-pool.md': strToU8(
      '# Shielded Pool\n## Overview\nThe privacy layer for credits.'
    ),
    'docs-platform-5.1.0/docs/protocol-ref/shielded-pool.md': strToU8(
      '# Shielded Pool\n## Token Purchase From Shielded Pool\nSpecific rules for the shielded pool.'
    ),
    'docs-platform-5.1.0/docs/reference/dapi.md': strToU8([
      '# DAPI', '```shell', '# Use base64', '```',
      '## getIdentityNonce', 'Returns the **current** nonce.',
      '```json', '{"example":"SampleResponse"}', '```',
      '## getIdentityBalance', 'Returns credits.', 'x'.repeat(5000)
    ].join('\n')),
    'docs-platform-5.1.0/docs/protocol-ref/errors.md': strToU8([
      '# Consensus errors', '## Data contract', '| Code | Error |', '| --- | --- |',
      ...Array.from({ length: 280 }, (_, i) => `| ${11000 + i} | ExampleError |`),
      '| 10251 | InvalidTokenBaseSupplyError |'
    ].join('\n'))
  })
  const responses = new Map([
    ['https://api.github.com/repos/dashpay/docs-platform/releases/latest', Response.json(release)],
    ['https://codeload.github.com/dashpay/docs-platform/zip/refs/tags/v5.1.0', new Response(zip)]
  ])
  context.mock.method(global, 'fetch', async url => responses.get(url) ?? new Response(null, { status: 404 }))
  await downloadDocs(file)

  return new PlatformDocs(file)
}

describe('PlatformDocs', () => {
  it('should find methods by name or keywords and preserve Markdown and source lines', async context => {
    const docs = await buildDocs(context)
    const [nonce] = docs.search('getIdentityNonce')

    assert.equal(nonce.version, release.tag_name)
    assert.match(nonce.title, /DAPI.*getIdentityNonce/)
    assert.equal(nonce.url, 'https://docs.dash.org/projects/platform/en/v5.1.0/docs/reference/dapi.html')
    assert.equal(nonce.text, 'Returns the **current** nonce.\n```json\n{"example":"SampleResponse"}\n```')
    assert.match(docs.search('identity nonce')[0].title, /getIdentityNonce/)
    assert.match(docs.search('identity balance')[0].title, /getIdentityBalance/)
    assert.ok(docs.search('getIdentityBalance').every(hit => hit.text.length <= 1600))
    assert.deepEqual(docs.search('ExcludedTutorial'), [])
  })

  it('should prefer the overview for broad queries and protocol rules for specific ones', async context => {
    const docs = await buildDocs(context)

    assert.equal(docs.search('shielded pool')[0].text, 'The privacy layer for credits.')
    assert.match(docs.search('shielded pool token purchase')[0].title, /Token Purchase/)
  })

  it('should find errors at the end of long tables using the cached index', async context => {
    const docs = await buildDocs(context)
    const matches = docs.search('ExampleError')
    await rm(docs.file)

    const [error] = docs.search('10251')

    assert.equal(matches.length, 3)
    assert.match(error.text, /10251.*InvalidTokenBaseSupplyError/)
    assert.ok(error.text.length <= 1600)
  })

  it('should keep the previous index on pre-releases or failed downloads', async context => {
    const { downloadDocs } = await import('../../scripts/download-platform-docs.mjs')
    const file = await tempIndex(context)
    await writeFile(file, 'previous')
    context.mock.method(global, 'fetch', async () => new Response(null, { status: 503 }))

    await assert.rejects(downloadDocs(file, { ...release, prerelease: true }), /stable/)
    await assert.rejects(downloadDocs(file, { ...release, draft: true }), /stable/)
    await assert.rejects(downloadDocs(file, release), /503/)
    assert.equal(await readFile(file, 'utf8'), 'previous')
  })
})
