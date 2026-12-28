'use client'

import type { ReactNode } from 'react'
import { ThemeProvider as NextThemeProvider } from 'next-themes'

interface ThemeProviderProps {
  children: ReactNode
}

export const ThemeProvider = ({ children }: ThemeProviderProps) => {
  return (
    <NextThemeProvider
      storageKey="pe-theme"
      defaultTheme="dark"
      enableSystem={false}
      enableColorScheme={false}
    >
      {children}
    </NextThemeProvider>
  )
}
