// 8-bit bot logos: a 16×16 sprite as 256 chars, "." clear or a PALETTE index.
export const SIZE = 16;
// Sweetie-16 picks: 0 is the outline, 7 the eyes.
export const PALETTE = ["#1a1c2c", "#b13e53", "#ef7d57", "#ffcd75", "#a7f070", "#38b764", "#41a6f6", "#f4f4f4"];

function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

// mulberry32
const rng = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// A mirrored space-invader sprite, the same for the same seed (a bot's name).
export function sprite(seed) {
  const r = rng(hash(seed));
  const main = 1 + Math.floor(r() * 6);
  const accent = 1 + ((main + 1 + Math.floor(r() * 4)) % 6);
  const g = Array.from({ length: SIZE }, () => Array(SIZE).fill("."));
  for (let y = 3; y < 13; y++)
    for (let x = 3; x < 8; x++) {
      if (r() > 0.45 + (x - 3) * 0.1) continue; // denser toward the middle
      g[y][x] = g[y][15 - x] = String(r() < 0.25 ? accent : main);
    }
  const eye = 5 + Math.floor(r() * 3);
  g[eye][6] = g[eye][9] = "7";
  g[eye][7] = g[eye][8] = String(main);
  // Outline every clear pixel touching the body.
  const body = (y, x) => g[y]?.[x] !== undefined && g[y][x] !== "." && g[y][x] !== "0";
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      if (g[y][x] === "." && (body(y - 1, x) || body(y + 1, x) || body(y, x - 1) || body(y, x + 1))) g[y][x] = "0";
  return g.map((row) => row.join("")).join("");
}
