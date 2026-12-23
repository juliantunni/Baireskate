import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Barlow_Condensed, Permanent_Marker, Rubik } from 'next/font/google'
import './globals.css'

// Rubik, the variable font (every weight from 300 to 900 in one file): titles, labels and the HUD numbers.
const rubik = Rubik({ subsets: ['latin'], style: ['normal', 'italic'], variable: '--font-rubik' })
// Barlow Condensed: running text, dialogs and the lines over the game.
const barlow = Barlow_Condensed({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-barlow' })
// Permanent Marker: the handwriting in the trick notebook ("Progreso").
const marker = Permanent_Marker({ subsets: ['latin'], weight: '400', variable: '--font-marker' })

const TITLE = 'Sesh Play!'
const DESCRIPTION = 'Multijugador online de skate para disfrutar con tus amigos y amigas. ¡Comparte tu mejor combo!'

export const metadata: Metadata = {
  metadataBase: new URL('https://seshplay.com'),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: TITLE,
  // What a shared link shows (WhatsApp, Instagram, X…).
  openGraph: { title: TITLE, description: DESCRIPTION, url: '/', siteName: TITLE, type: 'website', locale: 'es_AR' },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
  generator: 'v0.app',
}

/**
 * The game lives at seshplay.com. On an old address (seshplay.vercel.app,
 * villaluroskate.vercel.app, www.seshplay.com) this sends you there and brings
 * what this browser kept of you (your player, so your coins, levels, skins and
 * quests; your name and settings) in the link's #fragment (which never reaches
 * a server); there, it's put back and the fragment dropped. Runs before
 * anything else reads it. After the first move an old address just sends you
 * over (so old settings don't overwrite newer ones). villaluroskate already
 * moved its players to seshplay.vercel.app, so once moved it sends you there
 * first (where your newer data is), which then carries it to seshplay.com.
 * Previews and local keep working where they are.
 */
const MOVE_SCRIPT = String.raw`(function(){try{
var NEW="seshplay.com",H=location.hostname,MOVED=localStorage.getItem("sesh-moved")==="1";
var OLD={"seshplay.vercel.app":NEW,"www.seshplay.com":NEW,"villaluroskate.vercel.app":MOVED?"seshplay.vercel.app":NEW};
if(OLD.hasOwnProperty(H)){
var to="https://"+OLD[H]+location.pathname+location.search;
if(!MOVED){var d={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&k.indexOf("sesh")===0&&k!=="sesh-moved")d[k]=localStorage.getItem(k);}
localStorage.setItem("sesh-moved","1");
to+="#carry="+btoa(unescape(encodeURIComponent(JSON.stringify(d)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");}
location.replace(to);return;}
var m=location.hash.match(/^#carry=([A-Za-z0-9_-]+)/);
if(m){var s=m[1].replace(/-/g,"+").replace(/_/g,"/");while(s.length%4)s+="=";
var o=JSON.parse(decodeURIComponent(escape(atob(s))));
var prev=localStorage.getItem("sesh-player");if(prev&&o["sesh-player"]&&prev!==o["sesh-player"])localStorage.setItem("sesh-player-before-move",prev);
for(var k in o){if(k.indexOf("sesh")===0&&typeof o[k]==="string")localStorage.setItem(k,o[k]);}
history.replaceState(null,"",location.pathname+location.search);}
}catch(e){}})();`

/**
 * "Patinar ya!" is on screen before the game's code has arrived (a slow phone): a tap then is kept
 * here, shown as taken (globals.css), and followed once the start screen is up (start-screen.tsx).
 */
const EARLY_TAP_SCRIPT = `document.addEventListener("click",function(e){if(!window.__seshUp&&e.target.closest&&e.target.closest("[data-early]"))document.documentElement.dataset.earlyTap="1"},true)`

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
    <html lang="es" suppressHydrationWarning className={`${rubik.variable} ${barlow.variable} ${marker.variable} bg-background`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOVE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: EARLY_TAP_SCRIPT }} />
      </head>
      <body className="antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
