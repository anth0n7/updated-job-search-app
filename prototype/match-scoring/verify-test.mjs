import fs from 'node:fs'; import { verify } from './verify.mjs';
const L = JSON.parse(fs.readFileSync('private/listings.json'));
const mut = { exact: s => s, case: s => s.toUpperCase(), smart: s => s.replace(/'/g, '’').replace(/"/g, '“'), bullets: s => '• ' + s, spaces: s => s.replace(/ /g, '\n  '), dashes: s => s.replace(/-/g, '–'), endDot: s => s + '.', ellipsis: s => { const w = s.split(' '); return w.slice(0, 5).join(' ') + ' ... ' + w.slice(8).join(' '); }, markdown: s => '**' + s + '**', glued: s => s.replace(/[,;] /g, ',') };
const bad = { number: s => s.replace(/\d+/, n => +n + 3), not: s => { const w = s.split(' '); w.splice(4, 0, 'not'); return w.join(' '); }, swap: s => { const w = s.split(' '); w[5] = 'kubernetes'; return w.join(' '); } };
const t = {};
for (const j of L) { const w = j.desc.split(/\s+/); for (let k = 40; k + 14 < w.length && k < 400; k += 40) { const q = w.slice(k, k + 14).join(' ');
  for (const [n, f] of Object.entries(mut)) { t['keep ' + n] ??= [0, 0]; t['keep ' + n][1]++; if (['exact', 'formatting'].includes(verify(f(q), j.desc))) t['keep ' + n][0]++; }
  for (const [n, f] of Object.entries(bad)) { const m = f(q); if (m === q) continue; t['reject ' + n] ??= [0, 0]; t['reject ' + n][1]++; if (verify(m, j.desc) === 'not_found') t['reject ' + n][0]++; } } }
console.log(t);
