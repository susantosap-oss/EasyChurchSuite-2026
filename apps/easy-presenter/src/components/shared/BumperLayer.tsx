'use client'

import { useState } from 'react'

/** Bumper picture / looping video (Settings → Output → Bumper), fills its 16:9 box; nothing when it fails to load */
export function BumperLayer({ url, kind }: { url: string; kind: 'image' | 'video' }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (failed === url) return null
  const fail = () => setFailed(url)
  return kind === 'video'
    ? <video src={url} autoPlay loop muted playsInline onError={fail} className="absolute inset-0 w-full h-full object-contain" />
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={url} alt="" onError={fail} className="absolute inset-0 w-full h-full object-cover" />
}
