import { useLayoutEffect, useRef, useState } from 'react'
import { useDrag } from '@use-gesture/react'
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
  const previousBounds = useRef<DOMRect | null>(null)

  function close() {
    onClose()
    previousBounds.current = null
    position.current = null
    setExpanded(false)
  }

  const { refs, floatingStyles, context, update, middlewareData } = useFloating({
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
          const data = { expanded }
          if (elements.floating.dataset.docked !== 'true') return { data }
          const viewport = window.visualViewport
          const width = viewport?.width ?? window.innerWidth
          const height = viewport?.height ?? window.innerHeight
          const freeWidth = width - rects.floating.width
          const freeHeight = height - rects.floating.height
          const left = position.current?.left ?? freeWidth / 2
          const top = position.current?.top ?? (expanded ? freeHeight / 2 : freeHeight - 12)
          return {
            data,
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

  useLayoutEffect(() => {
    const panel = refs.floating.current
    const before = previousBounds.current
    if (!panel || !before || !open) return
    if (middlewareData.dock?.expanded !== expanded) return
    previousBounds.current = null
    panel.style.removeProperty('transition')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const after = panel.getBoundingClientRect()
    if (!after.width || !after.height) return
    const animation = panel.animate(
      [
        {
          transform: `translate(${before.left}px, ${before.top}px) scale(${before.width / after.width}, ${before.height / after.height})`
        },
        { transform: getComputedStyle(panel).transform }
      ],
      { duration: expanded ? 220 : 180, easing: 'cubic-bezier(.2,0,0,1)' }
    )
    const cancel = () => animation.cancel()
    panel.addEventListener('pointerdown', cancel, true)
    return () => {
      panel.removeEventListener('pointerdown', cancel, true)
      cancel()
    }
  }, [expanded, open, refs.floating, middlewareData.dock?.expanded])

  function toggleExpanded() {
    const panel = refs.floating.current
    previousBounds.current = panel?.getBoundingClientRect() ?? null
    if (panel) {
      panel.style.transition = 'none'
    }
    if (expanded && panel) {
      panel.style.removeProperty('width')
      panel.style.removeProperty('height')
    }
    position.current = null
    setExpanded(!expanded)
  }

  const bindResize = useDrag(({ args: [edge], movement: [deltaX, deltaY], memo }) => {
    const panel = refs.floating.current
    if (!panel) return
    const start: DOMRect = memo ?? panel.getBoundingClientRect()
    const viewport = window.visualViewport
    const left = start.left - (viewport?.offsetLeft ?? 0)
    const top = start.top - (viewport?.offsetTop ?? 0)
    const west = edge.includes('w')
    const north = edge.includes('n')
    const maxWidth = west ? left + start.width : (viewport?.width ?? window.innerWidth) - left
    const maxHeight = north ? top + start.height : (viewport?.height ?? window.innerHeight) - top
    const width = start.width + (west ? -deltaX : edge.includes('e') ? deltaX : 0)
    const height = start.height + (north ? -deltaY : edge.includes('s') ? deltaY : 0)
    panel.style.width = `${Math.max(0, Math.min(width, maxWidth - 12))}px`
    panel.style.height = `${Math.max(0, Math.min(height, maxHeight - 12))}px`
    move({
      left: west ? left + start.width - panel.offsetWidth : left,
      top: north ? top + start.height - panel.offsetHeight : top
    })
    return start
  })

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
    bindResize,
    move,
    close
  }
}
