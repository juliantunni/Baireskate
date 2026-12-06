import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Barlow_Condensed, Rubik } from 'next/font/google'
import './globals.css'

// Rubik, the variable font (every weight from 300 to 900 in one file): titles, labels and the HUD numbers.
const rubik = Rubik({ subsets: ['latin'], variable: '--font-rubik' })
// Barlow Condensed: running text, dialogs and the lines over the game.
const barlow = Barlow_Condensed({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-barlow' })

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
    <html lang="es" className={`${rubik.variable} ${barlow.variable} bg-background`}>
      <body className="antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
