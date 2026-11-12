// The whole painting uses these 32 colours and nothing else.
// key: one character used in the sprite drawings; hex: the colour;
// dark: what that colour turns into under a cloud shadow.
export const PALETTE = [
  // sunny meadow greens
  { key: 'a', hex: '#d3e684', dark: 'c' }, // meadow highlight
  { key: 'b', hex: '#aed666', dark: 'd' }, // sunlit meadow
  { key: 'c', hex: '#82c25a', dark: 'd' }, // meadow
  { key: 'd', hex: '#58a658', dark: 'e' }, // fresh green, meadow shade
  { key: 'e', hex: '#3b8556', dark: 'f' }, // hedge, sunny fir
  // fir greens
  { key: 'f', hex: '#2f6b4f', dark: 'g' },
  { key: 'g', hex: '#215647', dark: 'h' },
  { key: 'h', hex: '#173d42', dark: 'h' }, // deepest green, outlines
  // field golds and woods
  { key: 'y', hex: '#f6e392', dark: 'o' }, // straw
  { key: 'o', hex: '#e9c75c', dark: 'k' }, // wheat gold
  { key: 'k', hex: '#cb9c48', dark: 'n' }, // ochre
  { key: 'n', hex: '#9b6b40', dark: 'm' }, // wood, ploughed earth
  { key: 'm', hex: '#5c3e36', dark: 'm' }, // dark wood, sprite outline
  // lilac-grey rock
  { key: '1', hex: '#ece6f0', dark: '2' },
  { key: '2', hex: '#c3bbd6', dark: '3' },
  { key: '3', hex: '#948db8', dark: '4' },
  { key: '4', hex: '#655f9a', dark: '5' }, // blue-violet shadow
  { key: '5', hex: '#3c3b6e', dark: '5' }, // deepest violet
  // snow, cream light
  { key: 'W', hex: '#ffffff', dark: 's' },
  { key: 's', hex: '#dce8f8', dark: 'L' }, // snow in shade
  { key: 'C', hex: '#fff3c4', dark: 'y' }, // warm cream: walls, light
  // roofs
  { key: 'r', hex: '#dc5a3c', dark: 'R' },
  { key: 'R', hex: '#a63a32', dark: 'm' },
  // water
  { key: 'u', hex: '#a6e0f4', dark: 'v' },
  { key: 'v', hex: '#52aae8', dark: 'w' },
  { key: 'w', hex: '#2f74c6', dark: '4' },
  // sky, zenith to horizon
  { key: '6', hex: '#3f8fe0', dark: '6' },
  { key: '7', hex: '#6cb0ee', dark: '7' },
  { key: '8', hex: '#a4d3f6', dark: '8' },
  { key: '9', hex: '#dcf0f6', dark: '9' },
  // cloud underside, flowers
  { key: 'L', hex: '#b9bfec', dark: '3' },
  { key: 'P', hex: '#f291b4', dark: 'R' },
];
// palette index 0 is "nothing painted"; colour n lives at index n + 1
export const INDEX = Object.fromEntries(PALETTE.map((c, i) => [c.key, i + 1]));
export const rgbOf = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
