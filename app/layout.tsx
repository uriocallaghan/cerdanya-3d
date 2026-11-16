import type { Metadata, Viewport } from 'next';
import { preload } from 'react-dom';
import { mercator, TERRITORY_BOUNDS } from '../lib/territory';
import { DEFAULT_LOOK, LOOKS } from '../lib/looks';
import './globals.css';
export const metadata: Metadata = {
  title: 'Cerdanya — atles en relleu',
  description:
    'L’Alta i la Baixa Cerdanya en 3D: el relleu, els 160 pobles i vint maneres de mirar la vall.',
  metadataBase: new URL('https://cerdanya.uriocallaghan.com'),
  icons: { icon: '/favicon.svg' },
};
/** The atlas fills the viewport, so the on-screen keyboard must resize the
 * content rather than pan a fixed canvas out of view. Pinch zoom stays
 * available: the map handles its own gestures and blocking it hurts access. */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#e8ebea',
  colorScheme: 'light',
};

/** Every tile at zoom `z` that touches the territory, as `z/x/y`. */
const tilesAt = (z: number) => {
  const [west, south, east, north] = TERRITORY_BOUNDS;
  const [x0, y0] = mercator(west, north),
    [x1, y1] = mercator(east, south);
  const n = 2 ** z,
    out: string[] = [];
  for (let x = Math.floor(x0 * n); x <= Math.floor(x1 * n); x++)
    for (let y = Math.floor(y0 * n); y <= Math.floor(y1 * n); y++)
      out.push(`${z}/${x}/${y}`);
  return out;
};

/** The photography a phone's opening view asks for, measured at 360, 390 and
 * 430 px wide: whatever falls outside it would only compete with the map
 * script for the same connection. */
const PHONE_PHOTOS = [
  '10/517/377',
  '10/518/377',
  '10/518/378',
  ...['1032/757', '1032/758', '1033/756', '1033/757', '1033/758']
    .concat(['1034/755', '1034/756', '1034/757', '1034/758'])
    .concat(['1035/755', '1035/756', '1035/757'])
    .map((t) => `11/${t}`),
];

/** The relief is the same whatever the view: the terrain always draws from
 * the zoom-11 elevation tiles of the whole valley, with zoom 10 under them
 * while they arrive. Without this they are first asked for once the map
 * script has downloaded and started -- a second on a 4G phone -- and the
 * screen waits on them. Started from the HTML, they travel alongside the
 * scripts at low priority and the map finds them in the HTTP cache. On a
 * phone the opening view also needs the zoom-11 photography, unless the
 * visitor's last look shows none, and a look drawn from the relief needs
 * the relief cut just inside the outline. */
const PREFETCH = `(()=>{try{
var d=${JSON.stringify(['5/16/11', ...tilesAt(10), ...tilesAt(11)])},
p=${JSON.stringify(PHONE_PHOTOS)},
nophoto=${JSON.stringify(LOOKS.filter((l) => !l.photo).map((l) => l.id))},
drawn=${JSON.stringify(LOOKS.filter((l) => l.under || l.relief || l.shade).map((l) => l.id))},
h=new URLSearchParams(location.hash.slice(1)).get('mapa'),l=h;
try{l=l||localStorage.getItem('cerdanya:look')}catch(e){}
if(${JSON.stringify(LOOKS.map((l) => l.id))}.indexOf(l)<0)l=${JSON.stringify(DEFAULT_LOOK.id)};
var go=function(s,t){for(var i=0;i<t.length;i++)fetch('/tiles/'+(s=='imagery'?'v2':'v3')+'/'+s+'/'+t[i]+'.webp',{priority:'low'}).catch(function(){})};
go('dem',d);
if(drawn.indexOf(l)>=0)go('inset',d);
if(innerWidth<900&&nophoto.indexOf(l)<0)go('imagery',p);
}catch(e){}})()`;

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
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFETCH }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
