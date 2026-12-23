import { useRef, useState, type PointerEvent } from 'react'
import {
  autoUpdate,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react'

export function useHeroPanel(open: boolean, onClose: () => void) {
  const [expanded, setExpanded] = useState(false)
  const position = useRef<{ left: number; top: number } | null>(null)

  function close() {
    onClose()
    position.current = null
    setExpanded(false)
  }

  const { refs, floatingStyles, context, update } = useFloating({
    open,
    onOpenChange: next => {
      if (!next) close()
    },
    strategy: 'fixed',
    placement: 'bottom',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ rects, availableHeight, elements }) {
          const viewport = window.visualViewport
          const height = viewport?.height ?? window.innerHeight
          const docked =
            expanded ||
            (elements.floating.id === 'hero-assistant' &&
              (window.matchMedia('(max-width: 48em)').matches || availableHeight < 260))
          elements.floating.dataset.docked = String(docked)
          elements.floating.style.setProperty('--anchor', `${rects.reference.width}px`)
          elements.floating.style.setProperty(
            '--available',
            `${docked ? height - 24 : availableHeight}px`
          )
        }
      }),
      {
        name: 'dock',
        options: expanded,
        fn({ elements, rects }) {
          if (elements.floating.dataset.docked !== 'true') return {}
          const viewport = window.visualViewport
          const width = viewport?.width ?? window.innerWidth
          const height = viewport?.height ?? window.innerHeight
          const freeWidth = width - rects.floating.width
          const freeHeight = height - rects.floating.height
          const left = position.current?.left ?? freeWidth / 2
          const top = position.current?.top ?? (expanded ? freeHeight / 2 : freeHeight - 12)
          return {
            x: (viewport?.offsetLeft ?? 0) + Math.max(12, Math.min(left, freeWidth - 12)),
            y: (viewport?.offsetTop ?? 0) + Math.max(12, Math.min(top, freeHeight - 12))
          }
        }
      }
    ]
  })
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useDismiss(context, { outsidePress: !expanded })
  ])

  function toggleExpanded() {
    const panel = refs.floating.current
    if (expanded && panel) {
      panel.style.removeProperty('width')
      panel.style.removeProperty('height')
    }
    position.current = null
    setExpanded(!expanded)
  }

  function rememberPosition(event: PointerEvent<HTMLElement>) {
    if (!expanded || event.target !== event.currentTarget) return
    const bounds = event.currentTarget.getBoundingClientRect()
    position.current = {
      left: bounds.left - (window.visualViewport?.offsetLeft ?? 0),
      top: bounds.top - (window.visualViewport?.offsetTop ?? 0)
    }
  }

  function move(next: { left: number; top: number }) {
    position.current = next
    update()
  }

  return {
    refs,
    floatingStyles,
    getReferenceProps,
    getFloatingProps,
    expanded,
    toggleExpanded,
    rememberPosition,
    move,
    close
  }
}
