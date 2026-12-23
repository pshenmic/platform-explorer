import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ask,
  lifetime,
  readConversations,
  saveConversations,
  type Conversation
} from './assistantApi'

type Chat = Conversation & { pending?: string; error?: string }

export function useAssistant(network: string) {
  const key = `pe:assistant:${network}`
  const [chats, setChats] = useState<Chat[]>(() => readConversations(key))
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [activeId, setActiveId] = useState<string | undefined>(chats[0]?.id)
  const requests = useRef(new Map<string, AbortController>())
  const active = chats.find(chat => chat.id === activeId)
  const draftId = active?.id ?? 'new'

  const setDraft = useCallback((id: string, value: string) => {
    setDrafts(current => {
      const next = { ...current }
      if (value) next[id] = value
      else delete next[id]
      return next
    })
  }, [])

  const remove = useCallback(
    (id: string) => {
      requests.current.get(id)?.abort()
      requests.current.delete(id)
      setDraft(id, '')
      setChats(current => current.filter(chat => chat.id !== id))
    },
    [setDraft]
  )

  useEffect(() => {
    const controllers = requests.current
    return () => {
      for (const controller of controllers.values()) controller.abort()
      controllers.clear()
    }
  }, [])

  useEffect(() => {
    saveConversations(key, chats)
    if (!chats.length) return
    const next = Math.min(...chats.map(chat => chat.updatedAt)) + lifetime
    const timer = setTimeout(
      () => {
        for (const chat of chats) {
          if (chat.updatedAt + lifetime <= Date.now()) remove(chat.id)
        }
      },
      Math.max(0, next - Date.now())
    )
    return () => clearTimeout(timer)
  }, [key, chats, remove])

  function update(id: string, changes: Partial<Chat>) {
    setChats(current => current.map(item => (item.id === id ? { ...item, ...changes } : item)))
  }

  async function submit(value: string, fresh = false) {
    const query = value.trim()
    const previous = fresh ? undefined : active
    const id = previous?.id ?? crypto.randomUUID()
    if (!query || requests.current.has(id)) return
    const controller = new AbortController()
    requests.current.set(id, controller)
    const chat: Chat = {
      id,
      pending: query,
      updatedAt: Date.now(),
      messages: previous?.messages ?? [],
      title: previous?.title ?? query.slice(0, 80)
    }
    if (!previous && chats.length >= 10) remove(chats[chats.length - 1].id)
    if (!fresh) setDraft(draftId, '')
    setChats(current => [chat, ...current.filter(item => item.id !== id)])
    setActiveId(id)
    try {
      const answer = await ask(query, chat.messages, controller.signal)
      if (controller.signal.aborted) return
      const messages: Conversation['messages'] = [
        ...chat.messages,
        { role: 'user', content: query },
        { role: 'assistant', content: answer }
      ]
      update(id, { messages: messages.slice(-20), updatedAt: Date.now(), pending: '' })
    } catch (reason) {
      const error = controller.signal.aborted
        ? ''
        : reason instanceof Error && reason.name === 'Error'
          ? reason.message
          : 'Could not get an answer. Please retry.'
      if (requests.current.has(id)) setDraft(id, query)
      update(id, { pending: '', error })
    } finally {
      requests.current.delete(id)
    }
  }

  return {
    chats,
    active,
    messages: active?.messages ?? [],
    pending: active?.pending,
    error: active?.error,
    draft: drafts[draftId] ?? '',
    onDraftChange: (draft: string) => setDraft(draftId, draft),
    select: setActiveId,
    remove,
    submit,
    stop: () => active && requests.current.get(active.id)?.abort()
  }
}
