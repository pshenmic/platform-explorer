'use client'

import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

export default function ThemeToggle() {
  const { setTheme } = useTheme()

  return (
    <button
      type="button"
      className="Navbar__ThemeToggle"
      aria-label="Toggle color theme"
      title="Toggle color theme"
      onClick={() => setTheme(theme => (theme === 'light' ? 'dark' : 'light'))}
    >
      <Sun aria-hidden="true" size={18} />
      <Moon aria-hidden="true" size={18} />
    </button>
  )
}
