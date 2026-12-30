import { afterEach, expect, test } from '@jest/globals'
import {
  lifetime,
  persistConversation,
  readConversations,
  type Conversation
} from '../app/home/assistantApi'

const key = 'pe:assistant:testnet'

function chat(id: string, updatedAt = Date.now()): Conversation {
  return {
    id,
    title: id,
    updatedAt,
    messages: [
      { role: 'user', content: id },
      { role: 'assistant', content: 'Answer' }
    ]
  }
}

afterEach(() => localStorage.removeItem(key))

test('updating one conversation preserves chats saved by another tab', async () => {
  const first = chat('first', Date.now() - 1000)
  await persistConversation(key, first)
  await persistConversation(key, chat('second'))
  await persistConversation(key, chat('first'), first.updatedAt)
  expect(readConversations(key).map(item => item.id)).toEqual(['first', 'second'])
})

test('a late answer cannot replace a newer reply or restore a deleted chat', async () => {
  const original = chat('first', Date.now() - 1000)
  const updated = chat('first')
  await persistConversation(key, updated)
  expect(await persistConversation(key, original, original.updatedAt)).toBe(false)
  expect(readConversations(key)).toEqual([updated])
  await persistConversation(key, updated.id)
  expect(await persistConversation(key, updated, updated.updatedAt)).toBe(false)
  expect(readConversations(key)).toEqual([])
})

test('expired or invalid entries are excluded from history', () => {
  const current = chat('current')
  localStorage.setItem(key, JSON.stringify([null, {}, chat('old', Date.now() - lifetime), current]))
  expect(readConversations(key)).toEqual([current])
})
