import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { write } from '../../../public/propostes/manuscrit/pen.js';
const c = createCanvas(1400, 900), x = c.getContext('2d');
x.fillStyle = '#efe3c6'; x.fillRect(0, 0, 1400, 900);
const lines = ['abcdefghijklmnopqrstuvwxyz çàèéíòóúïü l·l d\'Urtx.,:', 'La Cerdanya és vall plana e graciosa, posada entre', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'Puigcerdà Llívia Bellver Èguet Montlluís Naüja Oceja', 'los segadors seguen lo blat ab les falçs'];
let y = 110;
for (const l of lines) { write(x, l, 30, y, 9, { color: l === lines[2] ? '#b0281c' : '#2b1d14' }); y += 90; }
write(x, 'Puigcerdà', 30, y + 40, 4, { color: '#b0281c' }); write(x, 'la Guingueta d\'Ix', 300, y + 40, 3, { color: '#2546a8' });
write(x, 'Sallagosa', 30, y + 120, 2.2, { color: '#b0281c' });
fs.writeFileSync(process.argv[2], c.toBuffer('image/png'));
