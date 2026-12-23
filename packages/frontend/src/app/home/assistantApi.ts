export type Message = { role: 'user' | 'assistant'; content: string }

export type Conversation = {
  id: string
  title: string
  messages: Message[]
  updatedAt: number
}

export const lifetime = 30 * 60 * 1000

export function readConversations(key: string): Conversation[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? '[]')
    const chats = Array.isArray(saved)
      ? saved
      : [
          {
            id: 'previous',
            title: saved.messages?.[0]?.content,
            messages: saved.messages,
            updatedAt: saved.expiresAt - lifetime
          }
        ]
    return chats
      .filter(
        chat =>
          typeof chat?.id === 'string' &&
          typeof chat.title === 'string' &&
          Number.isFinite(chat.updatedAt) &&
          chat.updatedAt + lifetime > Date.now() &&
          Array.isArray(chat.messages) &&
          chat.messages.length > 0 &&
          chat.messages.every(
            (item: Message) =>
              ['user', 'assistant'].includes(item?.role) && typeof item.content === 'string'
          )
      )
      .slice(0, 10)
  } catch {
    return []
  }
}

export function saveConversations(key: string, chats: Conversation[]) {
  try {
    const saved = chats
      .filter(chat => chat.messages.length)
      .map(({ id, title, messages, updatedAt }) => ({ id, title, messages, updatedAt }))
    if (saved.length) sessionStorage.setItem(key, JSON.stringify(saved))
    else sessionStorage.removeItem(key)
  } catch {}
}

export async function ask(query: string, messages: Message[], signal: AbortSignal) {
  const history = messages.map(({ role, content }) => ({
    role,
    content: Array.from(content).slice(0, 4000).join('')
  }))
  const response = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, history }),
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
