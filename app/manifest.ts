import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'daily oof',
    short_name: 'daily oof',
    description: 'the things you are putting off, neatly listed.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0b0b',
    theme_color: '#0a0b0b',
    icons: [
      { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
