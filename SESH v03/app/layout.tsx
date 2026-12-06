import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Rubik } from 'next/font/google'
import './globals.css'

// Rubik as a variable font (every weight from 300 to 900 in one file): body text and the heavy display lettering.
const rubik = Rubik({ subsets: ['latin'], variable: '--font-rubik' })

export const metadata: Metadata = {
  title: 'Sesh v03 — Skate',
  description:
    'Juego de skate: una ardilla patinando la cocina o el skatepark de Villa Luro. Trucos con flick, grinds, manuals y bowls.',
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
    <html lang="es" className={`${rubik.variable} bg-background`}>
      <body className="antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
