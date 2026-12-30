import { useEffect, useRef, useState } from 'react'

export default function useNearViewport<T extends HTMLElement = HTMLDivElement>(
  rootMargin = '400px'
) {
  const ref = useRef<T | null>(null)
  const [enabled, setEnabled] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (!('IntersectionObserver' in window)) {
      setEnabled(true)
      return
    }
    const observer = new IntersectionObserver(
      entries => {
        if (!entries.some(entry => entry.isIntersecting)) return
        setEnabled(true)
        observer.disconnect()
      },
      { rootMargin }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [rootMargin])

  return { ref, enabled }
}
