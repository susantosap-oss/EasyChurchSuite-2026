import type { Metadata } from 'next'
import { Plus_Jakarta_Sans } from 'next/font/google'
import './globals.css'

// App interface font — self-hosted at build time (works offline). Slides use their own fonts.
const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-jakarta', display: 'swap' })

export const metadata: Metadata = {
  title: 'EasyChurch Suite',
  description: 'Lightweight church presentation software',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className="dark">
      <body className={`${jakarta.variable} font-sans bg-surface-dark text-white antialiased`}>
        {children}
      </body>
    </html>
  )
}
