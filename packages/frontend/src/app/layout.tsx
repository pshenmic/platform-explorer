import type { ReactNode } from 'react'
import type { Viewport } from 'next'
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import RootComponent from '../components/layout/RootComponent'
import { Montserrat, Open_Sans as OpenSans, Roboto_Mono as RobotoMono } from 'next/font/google'
import '../styles/tokens/index.css'
import '../styles/theme.css'

const montserrat = Montserrat({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  display: 'swap',
  preload: true,
  adjustFontFallback: true,
  variable: '--font-montserrat'
})
const openSans = OpenSans({
  subsets: ['latin'],
  display: 'swap',
  preload: true,
  adjustFontFallback: true,
  variable: '--font-open-sans'
})
const robotoMono = RobotoMono({
  subsets: ['latin'],
  display: 'swap',
  preload: true,
  adjustFontFallback: true,
  variable: '--font-roboto-mono'
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1
}

export const metadata = {
  metadataBase: process.env.NEXT_PUBLIC_BASE_URL
    ? new URL(process.env.NEXT_PUBLIC_BASE_URL)
    : undefined
}

interface RootLayoutProps {
  children: ReactNode
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="en"
      data-theme="dark"
      data-scroll-behavior="smooth"
      style={{ colorScheme: 'dark' }}
      className={`${montserrat.variable} ${openSans.variable} ${robotoMono.variable}`}
    >
      <body className={openSans.className}>
        <RootComponent>{children}</RootComponent>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  )
}
