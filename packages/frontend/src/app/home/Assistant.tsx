import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDrag } from '@use-gesture/react'
import {
  ArrowUp,
  Frown,
  History,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  X
} from 'lucide-react'
import { validateInput } from '../../components/search/searchQuery'
import Tooltip from '../../components/ui/Tooltips/Tooltip'
import {
  AssistantHistory,
  ConversationSwitcher,
  chatIcon,
  useHistoryPanel
} from './AssistantHistory'
import { AssistantWelcome } from './AssistantWelcome'
import { useChatPanel } from './useChatPanel'
import { useAssistant } from './useAssistant'
import './Assistant.css'

const loadAnswer = () => import('./AssistantAnswer')
const AssistantAnswer = lazy(loadAnswer)

type AssistantState = ReturnType<typeof useAssistant>

function focusComposer(field: HTMLTextAreaElement | null) {
  if (window.matchMedia('(pointer: fine)').matches) field?.focus({ preventScroll: true })
}

type PanelProps = {
  onClose: () => void
  trigger: React.RefObject<HTMLButtonElement | null>
  network: string
}

const waitingMessages = [
  'Preparing your answer…',
  'You can switch chats while you wait.',
  'You can minimize this chat, too.',
  'Still waiting for a response…'
]

function WaitingText({ message, last }: { message: string; last: boolean }) {
  const [length, setLength] = useState(0)
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer: number
    function animate() {
      window.clearTimeout(timer)
      const start = performance.now()
      function update() {
        const elapsed = performance.now() - start
        if (motion.matches) {
          setLength(message.length)
        } else if (elapsed < 600) {
          setLength(Math.floor((message.length * elapsed) / 600))
          timer = window.setTimeout(update, 600 / message.length)
        } else if (last || elapsed < 9400) {
          setLength(message.length)
          if (!last) timer = window.setTimeout(update, 9400 - elapsed)
        } else {
          const remaining = Math.max(0, Math.ceil((message.length * (9800 - elapsed)) / 400))
          setLength(remaining)
          if (remaining) timer = window.setTimeout(update, 400 / message.length)
        }
      }
      update()
    }
    animate()
    motion.addEventListener('change', animate)
    return () => {
      motion.removeEventListener('change', animate)
      window.clearTimeout(timer)
    }
  }, [message, last])

  return (
    <p role="status">
      <span>{message}</span>
      <span aria-hidden data-blink={length === message.length}>
        {message.slice(0, length)}
      </span>
    </p>
  )
}

function AnswerStatus({ seconds }: { seconds?: number }) {
  return (
    <div className="Assistant__Byline">
      <Sparkles size={18} aria-hidden />
      Platform AI
      <span className="Assistant__Signal" aria-hidden>
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      {seconds === undefined ? (
        <Frown size={16} aria-hidden />
      ) : (
        <time aria-hidden>{seconds}s</time>
      )}
    </div>
  )
}

function PendingAnswer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000))
  const index = Math.min(Math.floor(seconds / 10), waitingMessages.length - 1)
  const message = waitingMessages[index]

  return (
    <div className="Assistant__Pending">
      <AnswerStatus seconds={seconds} />
      <WaitingText key={message} message={message} last={index === waitingMessages.length - 1} />
    </div>
  )
}

export default function Assistant({
  open,
  onAnswer,
  ...props
}: PanelProps & { open: boolean; onAnswer: () => void }) {
  const assistant = useAssistant(props.network, onAnswer)
  const panel = useChatPanel(props.trigger, props.onClose, open)
  if (!panel.isMounted) return null
  return <ChatPanel {...props} assistant={assistant} panel={panel} />
}

function ChatPanel({
  assistant,
  panel,
  onClose
}: PanelProps & { assistant: AssistantState; panel: ReturnType<typeof useChatPanel> }) {
  const {
    messages,
    pending,
    error,
    chats,
    tabs,
    closeTab,
    active,
    select,
    remove,
    stop,
    draft,
    onDraftChange,
    submit: onAsk
  } = assistant
  const { refs, floatingStyles, getFloatingProps, expanded, toggleExpanded, bindResize, move } =
    panel
  const welcome = !active
  const expandLabel = expanded ? 'Collapse chat' : 'Expand chat'
  const feed = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const readingHistory = useRef(false)
  const activeId = active?.id
  const scrollPositions = useRef(new Map<string, number>())
  const [historyOpen, setHistoryOpen] = useState(false)
  const { mounted: historyMounted, ref: historyPanel } = useHistoryPanel(historyOpen)
  const historyButton = useRef<HTMLButtonElement>(null)
  const historyLabel = historyOpen ? 'Back to chat' : 'View all history'
  useEffect(() => {
    if (!chats.length) setHistoryOpen(false)
  }, [chats.length])

  function openChat(id?: string) {
    select(id)
    setHistoryOpen(false)
    composer.current?.setCustomValidity('')
    if (!historyOpen) focusComposer(composer.current)
  }
  const ExpandIcon = expanded ? Minimize2 : Maximize2
  const drag = useDrag(({ offset: [left, top] }) => move({ left, top }), {
    enabled: expanded,
    from: () => {
      const bounds = feed.current?.closest('.Assistant')?.getBoundingClientRect()
      return [
        (bounds?.left ?? 0) - (window.visualViewport?.offsetLeft ?? 0),
        (bounds?.top ?? 0) - (window.visualViewport?.offsetTop ?? 0)
      ]
    },
    keyboardDisplacement: 24
  })
  useEffect(() => {
    if (historyOpen) {
      historyButton.current?.focus({ preventScroll: true })
    } else focusComposer(composer.current)
  }, [historyOpen])
  useEffect(() => {
    if (pending) void loadAnswer().catch(() => undefined)
  }, [pending])
  useLayoutEffect(() => {
    const list = feed.current
    if (!list) return
    const saved = activeId ? scrollPositions.current.get(activeId) : undefined
    readingHistory.current = saved !== undefined
    if (saved !== undefined) list.scrollTop = saved
  }, [activeId])
  useLayoutEffect(() => {
    const list = feed.current
    if (!list) return
    if (readingHistory.current || (!messages.length && !pending && !error)) return
    const last = list.lastElementChild
    if (last instanceof HTMLElement) {
      list.scrollTop = last === list.firstElementChild ? 0 : last.offsetTop
    }
  }, [pending, messages, error])

  return (
    <section
      {...getFloatingProps()}
      id="assistant-chat"
      ref={refs.setFloating}
      style={floatingStyles}
      className="Assistant"
      aria-label="Ask AI"
      inert={!panel.open}
      data-expanded={expanded}
      data-welcome={welcome}
      data-history={historyOpen}
      onKeyDownCapture={event => {
        if (historyOpen && event.key === 'Escape') {
          event.stopPropagation()
          setHistoryOpen(false)
        }
      }}
    >
      <div className="Assistant__Surface" ref={panel.surface} aria-hidden />
      <header className="Assistant__Header">
        <div
          {...drag()}
          className="Assistant__Handle"
          role={expanded ? 'group' : undefined}
          aria-label={expanded ? 'Move chat with arrow keys' : undefined}
          tabIndex={expanded ? 0 : undefined}
        >
          <strong className="Assistant__Brand">
            <Sparkles size={20} aria-hidden /> <span>Platform AI</span>
          </strong>
        </div>
        {expanded && (
          <nav className="Assistant__Tabs" aria-label="Open conversations">
            {tabs.map(chat => {
              const Icon = chatIcon(chat.title)
              return (
                <div key={chat.id} className="Assistant__Tab">
                  <button
                    type="button"
                    aria-current={(!historyOpen && activeId === chat.id) || undefined}
                    onClick={() => openChat(chat.id)}
                  >
                    <Icon size={16} aria-hidden />
                    <span>{chat.title}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close tab: ${chat.title}`}
                    onClick={() => closeTab(chat.id)}
                  >
                    <X size={14} aria-hidden />
                  </button>
                </div>
              )
            })}
            <button
              type="button"
              aria-current={(!historyOpen && welcome) || undefined}
              onClick={() => openChat()}
            >
              <Plus size={16} aria-hidden /> New chat
            </button>
          </nav>
        )}
        {!historyOpen && active && (
          <ConversationSwitcher chats={chats} active={active} onSelect={openChat} />
        )}
        {!historyOpen && !welcome && (
          <Tooltip content="New chat" placement="bottom">
            <button
              type="button"
              className="Assistant__New"
              aria-label="New chat"
              onClick={() => openChat()}
            >
              <Plus size={17} />
            </button>
          </Tooltip>
        )}
        {chats.length > 0 && (
          <Tooltip content={historyLabel} placement="bottom">
            <button
              type="button"
              ref={historyButton}
              aria-label={historyLabel}
              aria-pressed={historyOpen}
              onClick={() => setHistoryOpen(current => !current)}
            >
              <History size={17} />
            </button>
          </Tooltip>
        )}
        <Tooltip content={expandLabel} placement="bottom">
          <button type="button" aria-label={expandLabel} onClick={toggleExpanded}>
            <ExpandIcon size={15} />
          </button>
        </Tooltip>
        <Tooltip content="Close assistant" placement="bottom">
          <button type="button" aria-label="Close assistant" onClick={onClose}>
            <X size={17} />
          </button>
        </Tooltip>
      </header>
      <div className="Assistant__Pages">
        <div className="Assistant__Conversation" inert={historyOpen}>
          <div
            key={active?.id ?? 'new'}
            className="Assistant__Feed"
            ref={feed}
            role="log"
            aria-label="Conversation"
            onScroll={event => {
              const list = event.currentTarget
              readingHistory.current = list.scrollHeight - list.scrollTop - list.clientHeight > 8
              if (active) {
                if (readingHistory.current) scrollPositions.current.set(active.id, list.scrollTop)
                else scrollPositions.current.delete(active.id)
              }
            }}
          >
            {welcome && <AssistantWelcome onAsk={onAsk} />}
            {messages.map(
              (message, index) =>
                message.role === 'user' && (
                  <div key={`${index}:${message.content}`}>
                    <p className="Assistant__Question">{message.content}</p>
                    <Suspense fallback={<span role="status">Formatting answer…</span>}>
                      <AssistantAnswer
                        question={message.content}
                        text={messages[index + 1]?.content ?? ''}
                      />
                    </Suspense>
                  </div>
                )
            )}
            {active && (pending || error) && (
              <div>
                <p className="Assistant__Question">{pending || error?.query}</p>
                {error ? (
                  <div className="Assistant__Error">
                    <AnswerStatus />
                    <span role="alert">{error.message}</span>
                    {draft === error.query && (
                      <button type="submit" form="assistant-composer">
                        <RotateCcw size={15} aria-hidden />
                        Retry
                      </button>
                    )}
                  </div>
                ) : (
                  <PendingAnswer key={active.id} startedAt={active.startedAt ?? active.updatedAt} />
                )}
              </div>
            )}
          </div>
          <form
            id="assistant-composer"
            className="Assistant__Composer"
            onSubmit={event => {
              event.preventDefault()
              if (pending) {
                stop()
                return
              }
              const query = draft.trim()
              if (!query || !composer.current || !validateInput(composer.current)) return
              readingHistory.current = false
              if (active) scrollPositions.current.delete(active.id)
              onAsk(query)
              composer.current?.focus({ preventScroll: true })
            }}
          >
            <textarea
              ref={composer}
              readOnly={!!pending}
              aria-label="Question"
              rows={1}
              maxLength={1000}
              placeholder={messages.length || pending ? 'Ask a follow-up…' : 'Ask a question…'}
              value={draft}
              onChange={event => {
                event.currentTarget.setCustomValidity('')
                onDraftChange(event.currentTarget.value)
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  if (!pending) event.currentTarget.form?.requestSubmit()
                }
              }}
            />
            <button
              type="submit"
              formNoValidate={!!pending}
              aria-label={pending ? 'Stop' : 'Send'}
              disabled={!pending && !draft.trim()}
            >
              {pending ? <Square size={14} /> : <ArrowUp size={18} />}
            </button>
          </form>
        </div>
        <div ref={historyPanel} className="Assistant__History" inert={!historyOpen}>
          {historyMounted && (
            <AssistantHistory
              chats={chats}
              onSelect={openChat}
              onRemove={id => {
                scrollPositions.current.delete(id)
                remove(id)
              }}
            />
          )}
        </div>
      </div>
      {expanded &&
        ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'].map(edge => (
          <span
            key={edge}
            {...bindResize(edge)}
            onMouseDown={event => event.preventDefault()}
            aria-hidden
            className="Assistant__Resize"
            data-edge={edge}
            style={{ cursor: `${edge}-resize` }}
          />
        ))}
    </section>
  )
}
