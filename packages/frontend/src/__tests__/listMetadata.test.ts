import { expect, test } from '@jest/globals'
import { listMetadata, listParams } from '../app/pageMetadata'
import { listHref, listPage } from '../util/listPage'

test('tracking tags preserve SSR and do not enter canonical or sharing URLs', () => {
  const params = { page: '2', utm_source: 'mail' }
  expect(listParams(params)).toEqual({ page: 2, limit: 25, filtered: false })
  const result = listMetadata('/transactions', 'Transactions', 'Browse transactions.', params)
  expect(result.canonical).toBe('/transactions?page=2')
  expect(result.title).toContain('Page 2')
})

test('filtered results do not reuse the unfiltered server page', () => {
  const params = { transaction_type: ['A', 'B'] }
  expect(listParams(params).filtered).toBe(true)
  expect(listMetadata('/transactions', 'Transactions', '', params).canonical).toBeUndefined()
})

test('pagination preserves filters and omits the default page and size', () => {
  expect(listHref('/transactions', 1, 25, 'page=2&page-size=10&batch_type=A')).toBe(
    '/transactions?batch_type=A'
  )
  expect(listPage('-1', '9999')).toEqual({ page: 1, limit: 25 })
  expect(listPage('3', '10')).toEqual({ page: 3, limit: 10 })
})
