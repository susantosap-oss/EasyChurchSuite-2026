import { NextRequest } from 'next/server'
import { join, basename } from 'path'
import { serveFile } from '@/lib/fileServe'
import { propsDir, PROP_IMAGE_MIME } from '../../shared'

/** Serve an uploaded prop image */
export async function GET(req: NextRequest, { params }: { params: { name: string } }) {
  return serveFile(req, join(propsDir(), basename(decodeURIComponent(params.name))), PROP_IMAGE_MIME)
}
