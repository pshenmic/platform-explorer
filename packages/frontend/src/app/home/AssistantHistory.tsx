import { useOutsideClick } from '../../hooks/useOutsideClick'
import { useLayoutEffect, useState, useRef } from 'react'
import {
  ArrowLeftRight,
  Box,
  ChartColumn,
  Coins,
  Clock3,
  ChevronDown,
  Hourglass,
  Server,
  Fingerprint,
  Globe,
  MessageSquare,
  Search,
  Trash2
} from 'lucide-react'
import type { Conversation } from './assistantApi'
import './AssistantHistory.css'

const topics = [
  { pattern: /dpns|\.dash\b|domain|домен|имен[аи]/i, icon: Globe },
  { pattern: /reward|earning|наград|доход/i, icon: ChartColumn },
  { pattern: /epoch|эпох/i, icon: Hourglass },
  { pattern: /validator|masternode|валидатор|мастернод/i, icon: Server },
  { pattern: /\btime\b|врем[яе]|который час/i, icon: Clock3 },
  { pattern: /transaction|\btx\b|транзакц/i, icon: ArrowLeftRight },
  { pattern: /identit|идентич|айденти/i, icon: Fingerprint },
  { pattern: /token|токен/i, icon: Coins },
  { pattern: /\bblocks?\b|блок/i, icon: Box },
  { pattern: /chart|stats|volume|график|статистик/i, icon: ChartColumn }
]

export function chatIcon(title: string) {
  return topics.find(topic => topic.pattern.test(title))?.icon ?? MessageSquare
}

function newestFirst(chats: Conversation[]) {
  return [...chats].sort((first, second) => second.updatedAt - first.updatedAt)
}

const time = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

type ListProps = {
  chats: Conversation[]
  onSelect: (id?: string) => void
  activeId?: string
  onDelete?: (chat: Conversation) => void
}

function ConversationList({ chats, onSelect, activeId, onDelete }: ListProps) {
  const [query, setQuery] = useState('')
  const filter = query.trim().toLowerCase()
  const results = newestFirst(chats).filter(
    chat =>
      !filter ||
      chat.title.toLowerCase().includes(filter) ||
      chat.messages.some(message => message.content.toLowerCase().includes(filter))
  )
  return (
    <>
      {(chats.length > 5 || query) && (
        <label className="AssistantHistory__Search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            placeholder="Search conversations"
            aria-label="Search conversations"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </label>
      )}
      <div className="AssistantHistory__List" key={query}>
        {!results.length && <p role="status">No conversations found.</p>}
        {results.map(chat => {
          const Icon = chatIcon(chat.title)
          return (
            <div key={chat.id} className="AssistantHistory__Row">
              <button
                type="button"
                className="AssistantHistory__Select"
                aria-current={chat.id === activeId || undefined}
                onClick={() => onSelect(chat.id)}
              >
                <Icon size={18} aria-hidden />
                <span>{chat.title}</span>
                <time dateTime={new Date(chat.updatedAt).toISOString()}>
                  {time.format(chat.updatedAt)}
                </time>
              </button>
              {onDelete && (
                <button
                  type="button"
                  className="AssistantHistory__Delete"
                  aria-label={`Delete conversation: ${chat.title}`}
                  onClick={() => onDelete(chat)}
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

export function useHistoryPanel(open: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  useLayoutEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    if (!mounted) return
    const transitions = ref.current?.getAnimations() ?? []
    let cancelled = false
    void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
      if (!cancelled) setMounted(false)
    })
    return () => {
      cancelled = true
    }
  }, [open, mounted])
  return { ref, mounted: open || mounted }
}

export function ConversationSwitcher({
  chats,
  active,
  onSelect
}: Pick<ListProps, 'chats' | 'onSelect'> & { active: Conversation }) {
  const [switching, setSwitching] = useState(false)
  const dropdown = useHistoryPanel(switching)
  const Icon = chatIcon(active.title)
  const switcher = useRef<HTMLDivElement>(null)
  const titleButton = useRef<HTMLButtonElement>(null)
  useOutsideClick({ ref: switcher, enabled: switching, handler: () => setSwitching(false) })
  return (
    <div
      className="Assistant__Switcher"
      ref={switcher}
      onKeyDownCapture={event => {
        if (switching && event.key === 'Escape') {
          event.stopPropagation()
          setSwitching(false)
          titleButton.current?.focus({ preventScroll: true })
        }
      }}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setSwitching(false)
        }
      }}
    >
      <button
        type="button"
        ref={titleButton}
        aria-expanded={switching}
        aria-controls={switching ? 'assistant-conversations' : undefined}
        aria-label={`Switch conversation: ${active.title}`}
        onClick={() => setSwitching(!switching)}
      >
        <Icon size={18} aria-hidden />
        <strong>{active.title}</strong>
        <ChevronDown size={16} aria-hidden />
      </button>
      {dropdown.mounted && (
        <div
          id="assistant-conversations"
          className="AssistantHistory Assistant__Dropdown"
          ref={dropdown.ref}
          inert={!switching}
        >
          <ConversationList
            chats={chats}
            activeId={active.id}
            onSelect={id => {
              setSwitching(false)
              onSelect(id)
            }}
          />
        </div>
      )}
    </div>
  )
}

type HistoryProps = Pick<ListProps, 'chats' | 'onSelect'> & {
  onRemove: (id: string) => void
}

export function AssistantHistory({ chats, onSelect, onRemove }: HistoryProps) {
  const [deleting, setDeleting] = useState<Conversation | null>(null)
  return (
    <div className="AssistantHistory">
      <strong>Chat history</strong>
      <ConversationList chats={chats} onSelect={onSelect} onDelete={setDeleting} />
      <div className="AssistantHistory__Actions">
        {deleting ? (
          <>
            <span role="alert">Delete this chat?</span>
            <button type="button" onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="AssistantHistory__Delete"
              onClick={() => {
                onRemove(deleting.id)
                setDeleting(null)
              }}
            >
              Delete
            </button>
          </>
        ) : (
          <button type="button" className="Assistant__Action" onClick={() => onSelect()}>
            New Chat
          </button>
        )}
      </div>
    </div>
  )
}
