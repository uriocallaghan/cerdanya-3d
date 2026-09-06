import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'Cerdanya 3D — Un atles obert del Pirineu',
  description:
    'Sobrevola l’Alta i la Baixa Cerdanya. Explora el relleu en 3D i descobreix els seus pobles, amb els noms en català.',
  metadataBase: new URL('https://cerdanya-3d.goofy-fern-4116.chatgpt.site'),
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ca">
      <body>{children}</body>
    </html>
  );
}
