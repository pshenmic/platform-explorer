export type Message = { role: 'user' | 'assistant'; content: string }

export type Conversation = {
  id: string
  title: string
  messages: Message[]
  updatedAt: number
}

export const lifetime = 7 * 24 * 60 * 60 * 1000

export function readConversations(key: string): Conversation[] {
  try {
    const chats = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(chats)) return []
    return chats.filter(
      chat =>
        typeof chat?.id === 'string' &&
        typeof chat.title === 'string' &&
        Number.isFinite(chat.updatedAt) &&
        chat.updatedAt <= Date.now() &&
        chat.updatedAt + lifetime > Date.now() &&
        Array.isArray(chat.messages) &&
        chat.messages.length > 0 &&
        chat.messages.every(
          (item: Message) =>
            ['user', 'assistant'].includes(item?.role) && typeof item.content === 'string'
        )
    )
  } catch {
    return []
  }
}

export async function persistConversation(
  key: string,
  change: Conversation | string,
  previous?: number
) {
  function write() {
    const chats = readConversations(key)
    const id = typeof change === 'string' ? change : change.id
    if (previous !== undefined && chats.find(item => item.id === id)?.updatedAt !== previous)
      return false
    const saved = chats.filter(item => item.id !== id)
    if (typeof change !== 'string') saved.unshift(change)
    if (saved.length) localStorage.setItem(key, JSON.stringify(saved))
    else localStorage.removeItem(key)
    return true
  }
  try {
    return navigator.locks ? await navigator.locks.request(key, write) : write()
  } catch {
    return null
  }
}

export const epochRewardsPrompt = 'Chart rewards for the last 20 epochs'
export const dpnsOperationsPrompt = 'Chart DPNS operations by type'

const chartQueries = new Map([
  [
    epochRewardsPrompt,
    'Chart rewards for the last 20 completed epochs in ascending order. Use a Mermaid xychart bar chart with quoted epoch numbers. Keep the original values and label the title "Epoch rewards (credits)" for credits or "Epoch rewards (DASH)" for DASH.'
  ],
  [
    dpnsOperationsPrompt,
    'Show DPNS domain operations by type for the last 7 complete UTC days. Count indexed domain transitions only, excluding preorders. Return a Markdown table with Operation and Count columns and a final Total row. No chart or percentages. If unavailable, say so.'
  ]
])

export async function ask(query: string, messages: Message[], signal: AbortSignal) {
  const history = messages.map(({ role, content }) => ({
    role,
    content: Array.from(content).slice(0, 4000).join('')
  }))
  const response = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: history.length ? query : (chartQueries.get(query) ?? query),
      history
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(90000)])
  })
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After'))
    throw new Error(
      seconds > 0 ? `Too many requests. Retry in ${seconds}s.` : 'Please try again in a minute.'
    )
  }
  if (!response.ok) throw new Error('Assistant unavailable. Please try again later.')
  const { answer } = await response.json()
  if (typeof answer !== 'string' || !answer.trim())
    throw new Error('No answer received. Try again.')
  return answer
}
