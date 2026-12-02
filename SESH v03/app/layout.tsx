import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Pixelify_Sans, Press_Start_2P } from 'next/font/google'
import './globals.css'

const pixelify = Pixelify_Sans({ subsets: ['latin'], variable: '--font-pixelify' })
const pressStart = Press_Start_2P({ subsets: ['latin'], weight: '400', variable: '--font-press-start' })

export const metadata: Metadata = {
  title: 'Sesh v03 — Skate',
  description:
    'Juego de skate pixel art: una ardilla patinando la cocina o el skatepark de Villa Luro. Trucos con flick, grinds, manuals y bowls.',
  generator: 'v0.app',
}

export const viewport: Viewport = {
  themeColor: '#304060',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es" className={`${pixelify.variable} ${pressStart.variable} bg-background`}>
      <body className="antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
