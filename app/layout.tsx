import type { Metadata, Viewport } from 'next';
import { preload } from 'react-dom';
import './globals.css';
export const metadata: Metadata = {
  title: 'Cerdanya 3D — Un atles obert del Pirineu',
  description:
    'Sobrevola l’Alta i la Baixa Cerdanya. Explora el relleu en 3D i descobreix els seus pobles, amb els noms en català.',
  metadataBase: new URL('https://cerdanya-3d.uri-ocallaghan.chatgpt.site'),
};
/** The atlas fills the viewport, so the on-screen keyboard must resize the
 * content rather than pan a fixed canvas out of view. Pinch zoom stays
 * available: the map handles its own gestures and blocking it hurts access. */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#eef2f3',
  colorScheme: 'light',
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The map cannot start before the catalogue arrives, and the page only
  // asks for it once hydrated: start both downloads with the HTML instead.
  for (const file of ['places', 'municipalities'])
    preload(`/data/${file}.geojson`, { as: 'fetch', crossOrigin: 'anonymous' });
  return (
    <html lang="ca">
      <body>{children}</body>
    </html>
  );
}
