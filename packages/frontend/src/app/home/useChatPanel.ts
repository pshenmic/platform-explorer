import { useLayoutEffect, useRef, useState } from 'react'
import { useDrag } from '@use-gesture/react'
import {
  autoUpdate,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions,
  useTransitionStatus
} from '@floating-ui/react'

export function useChatPanel(
  trigger: React.RefObject<HTMLButtonElement | null>,
  onClose: () => void,
  open: boolean
) {
  const [expanded, setExpanded] = useState(false)
  const position = useRef<{ left: number; top: number } | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  const previousBounds = useRef<DOMRect | null>(null)

  const { refs, floatingStyles, context, update, middlewareData, isPositioned } = useFloating({
    open,
    elements: { reference: trigger.current },
    onOpenChange: next => {
      if (!next) onClose()
    },
    strategy: 'fixed',
    transform: false,
    placement: 'top-end',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(18),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ availableHeight, elements }) {
          const height = window.visualViewport?.height ?? window.innerHeight
          elements.floating.style.setProperty(
            '--available',
            `${expanded ? height - 24 : Math.max(0, availableHeight)}px`
          )
        }
      }),
      {
        name: 'dock',
        options: expanded,
        fn({ rects, x, y }) {
          const data = { expanded }
          const viewport = window.visualViewport
          const width = viewport?.width ?? window.innerWidth
          const height = viewport?.height ?? window.innerHeight
          const freeWidth = width - rects.floating.width
          const freeHeight = height - rects.floating.height
          const left = position.current?.left ?? freeWidth / 2
          const top = position.current?.top ?? freeHeight / 2
          const dockX = expanded
            ? (viewport?.offsetLeft ?? 0) + Math.max(12, Math.min(left, freeWidth - 12))
            : x
          const dockY = expanded
            ? (viewport?.offsetTop ?? 0) + Math.max(12, Math.min(top, freeHeight - 12))
            : y
          return { data, x: dockX, y: dockY }
        }
      }
    ]
  })
  const { getFloatingProps } = useInteractions([useDismiss(context, { outsidePress: false })])
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const closeDuration = reducedMotion ? 0 : 300
  const ready = middlewareData.dock?.expanded === expanded

  const { isMounted } = useTransitionStatus(context, {
    duration: closeDuration
  })

  useLayoutEffect(() => {
    if (isMounted) return
    position.current = null
    previousBounds.current = null
    setExpanded(false)
  }, [isMounted])

  useLayoutEffect(() => {
    const panel = refs.floating.current
    const shell = surface.current
    const button = trigger.current
    if (!isMounted || !ready || !panel || !shell || !button) return
    if (open && !isPositioned) {
      if (panel.dataset.visible === 'false') update()
      return
    }
    if (!open && panel.dataset.visible !== 'true') return

    const anchor = button.getBoundingClientRect()
    const circle = new DOMRect(
      anchor.right - anchor.height,
      anchor.top,
      anchor.height,
      anchor.height
    )
    const bounds = panel.getBoundingClientRect()
    const resizing = previousBounds.current !== null
    const interrupted = shell.getAnimations()
    const from =
      previousBounds.current ??
      (open && !interrupted.length ? circle : shell.getBoundingClientRect())
    previousBounds.current = null
    const to = open ? bounds : circle
    const opacity = getComputedStyle(shell).opacity
    for (const animation of interrupted) animation.cancel()
    if (reducedMotion) {
      panel.dataset.visible = String(open)
      return
    }

    const fold =
      open && !resizing && !interrupted.length
        ? button
            .getAnimations()
            .find(
              animation =>
                animation instanceof CSSTransition && animation.transitionProperty === 'width'
            )
        : undefined
    const delay = Math.max(
      0,
      Number(fold?.effect?.getComputedTiming().endTime ?? 0) - Number(fold?.currentTime ?? 0)
    )
    const duration = open ? 360 : closeDuration
    const frame = (rect: DOMRect) => ({
      transform: `translate(${rect.left - bounds.left}px, ${rect.top - bounds.top}px)`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      borderRadius: rect.width <= anchor.height ? `${anchor.height / 2}px` : '20px'
    })
    shell.animate(
      [
        { ...frame(from), opacity },
        { opacity: 1, offset: open ? 0.15 : 0.9 },
        { ...frame(to), opacity: open ? 1 : 0 }
      ],
      {
        duration,
        delay,
        easing: open ? 'cubic-bezier(.22,.75,.25,1)' : 'cubic-bezier(.55,0,.4,1)',
        fill: open ? 'backwards' : 'both'
      }
    )
    for (const child of panel.querySelectorAll<HTMLElement>(
      '.Assistant__Header, .Assistant__Pages'
    )) {
      const current = getComputedStyle(child).opacity
      for (const animation of child.getAnimations()) animation.cancel()
      child.animate(
        open ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: current }, { opacity: 0 }],
        {
          duration: open ? 140 : 70,
          delay: open ? delay + duration - 140 : 0,
          fill: 'backwards'
        }
      )
    }
    panel.dataset.visible = String(open)
  }, [
    open,
    ready,
    refs.floating,
    trigger,
    reducedMotion,
    isMounted,
    isPositioned,
    closeDuration,
    update
  ])

  function toggleExpanded() {
    const panel = refs.floating.current
    previousBounds.current = surface.current?.getBoundingClientRect() ?? null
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
    open,
    isMounted,
    surface,
    refs,
    floatingStyles,
    getFloatingProps,
    expanded,
    toggleExpanded,
    bindResize,
    move
  }
}
