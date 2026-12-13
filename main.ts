// The Fridge at 3 A.M. — a single procedural picture, drawn entirely in code.
// Inside the fridge, the leftovers are mid-poker-game when the door opens and
// the bulb catches them: milk, pickle, cheese and a little egg all freeze and
// stare straight at whoever just opened the door. The pickle is cheating —
// there is a spare ace tucked behind his back.
//
// No external assets, no image libraries: a tiny rasteriser plus a PNG
// encoder built on node:zlib. Deterministic: same bytes on every run.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------- rasteriser
type RGB = [number, number, number];
const px = new Uint8Array(W * H * 3);

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 3;
  const ia = 1 - a;
  px[i] = Math.round(c[0] * a + px[i] * ia);
  px[i + 1] = Math.round(c[1] * a + px[i + 1] * ia);
  px[i + 2] = Math.round(c[2] * a + px[i + 2] * ia);
}

function each(x0: number, y0: number, x1: number, y1: number, fn: (x: number, y: number) => void): void {
  const ax = Math.max(0, Math.floor(x0)), bx = Math.min(W - 1, Math.ceil(x1));
  const ay = Math.max(0, Math.floor(y0)), by = Math.min(H - 1, Math.ceil(y1));
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) fn(x, y);
}

function rect(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1): void {
  each(x0, y0, x1, y1, (x, y) => blend(x, y, c, a));
}

// Rounded rectangle via signed distance; `grow` inflates it for outlines.
function rrect(cx: number, cy: number, hw: number, hh: number, r: number, c: RGB, a = 1, grow = 0): void {
  const R = r + grow;
  each(cx - hw - grow - 1, cy - hh - grow - 1, cx + hw + grow + 1, cy + hh + grow + 1, (x, y) => {
    const qx = Math.abs(x - cx) - (hw + grow - R);
    const qy = Math.abs(y - cy) - (hh + grow - R);
    const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - R;
    if (d <= 0) blend(x, y, c, a);
    else if (d < 1.5) blend(x, y, c, a * (1.5 - d) / 1.5);
  });
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  each(cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1, (x, y) => {
    const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    if (d <= 1) blend(x, y, c, a);
    else if (d < 1.04) blend(x, y, c, a * (1.04 - d) / 0.04);
  });
}

function circle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  ellipse(cx, cy, r, r, c, a);
}

// Ring (for clock rims, mouths, chip edges).
function ring(cx: number, cy: number, rx: number, ry: number, thick: number, c: RGB, a = 1): void {
  each(cx - rx - thick, cy - ry - thick, cx + rx + thick, cy + ry + thick, (x, y) => {
    const d = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
    if (Math.abs(d - 1) * Math.min(rx, ry) <= thick / 2) blend(x, y, c, a);
  });
}

function segDist(x: number, y: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0, dy = y1 - y0;
  const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
}

function line(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  each(Math.min(x0, x1) - w, Math.min(y0, y1) - w, Math.max(x0, x1) + w, Math.max(y0, y1) + w, (x, y) => {
    const d = segDist(x, y, x0, y0, x1, y1);
    if (d <= w / 2) blend(x, y, c, a);
    else if (d < w / 2 + 1.5) blend(x, y, c, a * (w / 2 + 1.5 - d) / 1.5);
  });
}

function poly(pts: [number, number][], c: RGB, a = 1): void {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  each(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) blend(x, y, c, a);
  });
}

function polyOutline(pts: [number, number][], w: number, c: RGB, a = 1): void {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    line(p[0], p[1], q[0], q[1], w, c, a);
  }
}

// Rotated rectangle (playing cards, cheese, clock hands' bases).
function rotRect(cx: number, cy: number, hw: number, hh: number, ang: number, c: RGB, a = 1): [number, number][] {
  const cos = Math.cos(ang), sin = Math.sin(ang);
  const pts: [number, number][] = ([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]] as [number, number][])
    .map(([dx, dy]) => [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]);
  poly(pts, c, a);
  return pts;
}

// Soft radial glow.
function glow(cx: number, cy: number, r: number, c: RGB, strength: number): void {
  each(cx - r, cy - r, cx + r, cy + r, (x, y) => {
    const d = Math.hypot(x - cx, y - cy) / r;
    if (d < 1) blend(x, y, c, strength * (1 - d) ** 2);
  });
}

// Deterministic pseudo-random for sparkles / mist dots.
let seed = 0x3a11;
function rnd(): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

// ------------------------------------------------------------------- palette
const INK: RGB = [24, 30, 48];        // outlines
const NIGHT: RGB = [7, 13, 30];       // kitchen darkness around the fridge
const STEEL: RGB = [148, 168, 188];   // fridge shell
const STEEL_D: RGB = [96, 116, 140];
const CAVITY_T: RGB = [255, 243, 205]; // warm near the bulb
const CAVITY_B: RGB = [168, 205, 224]; // cold blue lower down
const SHELF: RGB = [226, 240, 246];
const WHITE: RGB = [252, 252, 248];
const RED: RGB = [214, 48, 56];
const GOLD: RGB = [245, 178, 49];

// --------------------------------------------------------------------- scene
// Night kitchen backdrop.
for (let y = 0; y < H; y++) {
  const t = y / H;
  rect(0, y, W - 1, y, [NIGHT[0] + 8 * t, NIGHT[1] + 10 * t, NIGHT[2] + 16 * t]);
}
// A few sleepy stars of kitchen dust in the dark margins.
for (let i = 0; i < 90; i++) {
  const x = rnd() * W, y = rnd() * H;
  if (x > 60 && x < 964 && y > 40 && y < 984) continue;
  circle(x, y, 1 + rnd() * 1.6, [190, 210, 240], 0.25 + rnd() * 0.4);
}

// Fridge shell and glowing cavity.
rrect(512, 512, 448, 472, 46, STEEL_D);
rrect(512, 512, 436, 460, 40, STEEL);
rrect(512, 512, 400, 424, 30, CAVITY_B);
each(112, 88, 912, 936, (x, y) => {
  const t = Math.max(0, Math.min(1, (y - 88) / 560));
  const qx = Math.abs(x - 512) - (400 - 30), qy = Math.abs(y - 512) - (424 - 30);
  const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 30;
  if (d <= 0) blend(x, y, [
    CAVITY_T[0] + (CAVITY_B[0] - CAVITY_T[0]) * t,
    CAVITY_T[1] + (CAVITY_B[1] - CAVITY_T[1]) * t,
    CAVITY_T[2] + (CAVITY_B[2] - CAVITY_T[2]) * t,
  ], 1);
});
// Side-wall shading so the cavity feels deep.
poly([[112, 120], [196, 196], [196, 828], [112, 904]], [120, 160, 190], 0.35);
poly([[912, 120], [828, 196], [828, 828], [912, 904]], [120, 160, 190], 0.35);
poly([[196, 828], [828, 828], [912, 904], [112, 904]], [110, 150, 185], 0.30);

// The bulb, and its cone of light falling on the poker table.
glow(512, 168, 430, [255, 214, 120], 0.55);
poly([[470, 176], [554, 176], [806, 700], [218, 700]], [255, 226, 150], 0.16);
rrect(512, 128, 34, 16, 7, INK);
circle(512, 170, 32, GOLD);
circle(512, 170, 27, [255, 248, 205]);
line(500, 184, 506, 160, 4, [232, 150, 40]);   // filament
line(506, 160, 514, 176, 4, [232, 150, 40]);
line(514, 176, 522, 158, 4, [232, 150, 40]);
glow(512, 168, 120, [255, 230, 160], 0.8);

// Wall clock on the back panel: exactly 3:00.
circle(782, 232, 62, INK);
circle(782, 232, 55, WHITE);
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2;
  const r0 = i % 3 === 0 ? 40 : 46;
  line(782 + Math.sin(a) * r0, 232 - Math.cos(a) * r0, 782 + Math.sin(a) * 50, 232 - Math.cos(a) * 50, i % 3 === 0 ? 6 : 3, INK);
}
line(782, 232, 782 + 34, 232, 9, INK);   // hour hand on 3
line(782, 232, 782, 232 - 46, 6, RED);   // minute hand on 12
circle(782, 232, 7, INK);

// Top shelf: sleepy jars and a cake pretending it was never touched.
function shelf(y: number): void {
  rect(150, y, 874, y + 10, SHELF);
  rect(150, y + 10, 874, y + 16, [150, 185, 205]);
  line(150, y, 874, y, 4, [255, 255, 255], 0.8);
}
function jar(cx: number, base: number, w: number, h: number, body: RGB, lid: RGB): void {
  rrect(cx, base - h / 2, w / 2, h / 2, 12, INK, 1, 4);
  rrect(cx, base - h / 2, w / 2, h / 2, 12, body);
  rrect(cx, base - h - 8, w / 2 + 3, 11, 5, lid);
  rect(cx - w / 2 + 9, base - h + 16, cx - w / 2 + 19, base - 18, WHITE, 0.45);
}
jar(232, 352, 76, 118, [232, 120, 90], RED);          // jam
jar(330, 352, 64, 92, [140, 196, 110], [70, 140, 80]); // peas
// Cake on a stand, one slice clearly missing, eyes shut in fake innocence.
ellipse(660, 348, 92, 14, [210, 225, 235]);
line(660, 352, 660, 330, 10, [170, 195, 215]);
poly([[586, 330], [734, 330], [734, 262], [660, 262], [612, 300]], INK);
poly([[592, 326], [728, 326], [728, 268], [662, 268], [618, 302]], [250, 205, 215]);
rect(592, 292, 728, 302, [255, 240, 244]);
for (const cx of [636, 676, 712]) { circle(cx, 258, 13, RED); circle(cx - 4, 253, 4, WHITE, 0.8); }
line(636, 288, 652, 288, 5, INK); line(688, 288, 704, 288, 5, INK); // shut eyes
shelf(352);

// ------------------------------------------------------------ the poker game
// Table: a big dinner plate on the middle shelf.
ellipse(512, 724, 322, 92, [90, 130, 160], 0.45);           // shadow
ellipse(512, 706, 318, 94, INK);
ellipse(512, 702, 308, 88, [38, 110, 96]);                  // green baize
ellipse(512, 700, 262, 70, [46, 132, 112]);
ring(512, 702, 308, 88, 7, [240, 246, 248]);

function eye(cx: number, cy: number, r: number, lookX = 0, lookY = 0): void {
  circle(cx, cy, r, WHITE);
  ring(cx, cy, r, r, 3.5, INK);
  circle(cx + lookX, cy + lookY, r * 0.45, INK);
  circle(cx + lookX - r * 0.15, cy + lookY - r * 0.18, r * 0.16, WHITE);
}
function oMouth(cx: number, cy: number, r: number): void {
  ellipse(cx, cy, r, r * 1.25, [90, 40, 44]);
  ring(cx, cy, r, r * 1.25, 3.5, INK);
}
function blush(cx: number, cy: number): void {
  ellipse(cx, cy, 15, 8, [250, 150, 150], 0.55);
}

// A fanned hand of cards; `ace` draws a big red A made of strokes.
function cards(cx: number, cy: number, baseAng: number, ace: boolean): void {
  for (let i = -1; i <= 1; i++) {
    const ang = baseAng + i * 0.34;
    const x = cx + Math.sin(ang) * 26, y = cy - Math.cos(ang) * 10 + Math.abs(i) * 7;
    const pts = rotRect(x, y, 30, 42, ang, WHITE);
    polyOutline(pts, 4, INK);
    const suit: RGB = i === 0 ? RED : INK;
    circle(x - 14, y - 24, 6, suit);
    if (ace && i === 0) {
      line(x - 13, y + 22, x, y - 16, 7, RED);
      line(x + 13, y + 22, x, y - 16, 7, RED);
      line(x - 8, y + 6, x + 8, y + 6, 6, RED);
    } else {
      circle(x, y + 4, 9, suit);
      circle(x - 11, y + 16, 6, suit);
      circle(x + 11, y + 16, 6, suit);
    }
  }
}

function chipStack(cx: number, base: number, n: number, c: RGB): void {
  for (let i = 0; i < n; i++) {
    const y = base - i * 11;
    ellipse(cx, y, 30, 11, INK);
    ellipse(cx, y - 3, 30, 11, c);
    ellipse(cx, y - 3, 17, 6, WHITE, 0.85);
  }
}

// --- Milk carton, left: the lookout who failed.
(function milk(): void {
  const cx = 238;
  ellipse(cx, 700, 86, 18, [60, 100, 130], 0.4);
  poly([[cx - 66, 700], [cx + 66, 700], [cx + 66, 452], [cx, 388], [cx - 66, 452]], INK);
  poly([[cx - 58, 694], [cx + 58, 694], [cx + 58, 456], [cx, 398], [cx - 58, 456]], WHITE);
  poly([[cx - 58, 456], [cx, 398], [cx + 58, 456]], [120, 180, 235]); // gable
  line(cx - 58, 456, cx + 58, 456, 5, INK);
  rect(cx - 58, 596, cx + 58, 694, [120, 180, 235]);                  // label band
  ellipse(cx - 30, 640, 22, 15, INK, 0.85);                            // cow spots
  ellipse(cx + 34, 666, 16, 11, INK, 0.85);
  circle(cx, 640, 17, WHITE); ring(cx, 640, 17, 17, 4, INK);           // label badge
  eye(cx - 26, 512, 17, 3, -2); eye(cx + 26, 512, 17, 3, -2);
  line(cx - 42, 480, cx - 14, 470, 6, INK);                            // raised brows
  line(cx + 14, 470, cx + 42, 480, 6, INK);
  oMouth(cx, 552, 10);
  blush(cx - 44, 542); blush(cx + 44, 542);
  line(cx + 56, 600, cx + 118, 648, 17, INK);                          // arm to cards
  line(cx + 56, 600, cx + 118, 648, 11, WHITE);
  cards(cx + 142, 648, 0.5, false);
  circle(cx + 118, 648, 13, WHITE); ring(cx + 118, 648, 13, 13, 4, INK);
})();

// --- Pickle, centre back: the dealer, and a cheat.
(function pickle(): void {
  const cx = 512;
  ellipse(cx, 668, 80, 16, [60, 100, 130], 0.4);
  line(cx, 640, cx, 372, 128, INK);                                    // capsule body
  line(cx, 640, cx, 372, 112, [86, 168, 74]);
  line(cx - 26, 610, cx - 26, 400, 26, [128, 204, 104], 0.8);          // sheen
  for (const [dx, dy] of [[-34, 470], [30, 520], [-28, 580], [36, 440], [8, 612]] as [number, number][]) {
    circle(cx + dx, dy, 7, [60, 128, 54]);
  }
  // Spare ace tucked behind his back, peeking out on the right.
  const pts = rotRect(cx + 96, 560, 30, 42, 0.5, WHITE);
  polyOutline(pts, 4, INK);
  line(cx + 82, 584, cx + 98, 540, 7, RED);
  line(cx + 112, 584, cx + 98, 540, 7, RED);
  line(cx + 88, 568, cx + 108, 568, 6, RED);
  eye(cx - 27, 452, 18, 0, -3); eye(cx + 27, 452, 18, 0, -3);
  line(cx - 44, 420, cx - 15, 410, 6, INK);
  line(cx + 15, 410, cx + 44, 420, 6, INK);
  oMouth(cx, 496, 11);
  blush(cx - 46, 488); blush(cx + 46, 488);
  line(cx - 54, 560, cx - 104, 620, 17, INK);                          // arms
  line(cx - 54, 560, cx - 104, 620, 11, [86, 168, 74]);
  line(cx + 54, 560, cx + 104, 620, 17, INK);
  line(cx + 54, 560, cx + 104, 620, 11, [86, 168, 74]);
  cards(cx, 632, 0, true);
  circle(cx - 104, 620, 13, [86, 168, 74]); ring(cx - 104, 620, 13, 13, 4, INK);
  circle(cx + 104, 620, 13, [86, 168, 74]); ring(cx + 104, 620, 13, 13, 4, INK);
})();

// --- Cheese wedge, right: all-in and regretting it.
(function cheese(): void {
  const cx = 788;
  ellipse(cx, 700, 92, 18, [60, 100, 130], 0.4);
  poly([[cx - 92, 694], [cx + 84, 694], [cx + 84, 470]], INK);
  poly([[cx - 82, 686], [cx + 76, 686], [cx + 76, 486]], [250, 196, 64]);
  poly([[cx - 82, 686], [cx + 76, 686], [cx + 76, 640], [cx - 30, 640]], [242, 168, 44]);
  for (const [dx, dy, r] of [[38, 560, 20], [-6, 624, 15], [48, 648, 12], [58, 512, 11]] as [number, number, number][]) {
    circle(cx + dx, dy, r, [222, 146, 32]);
    ring(cx + dx, dy, r, r, 4, [196, 118, 22]);
  }
  eye(cx + 18, 566, 16, -3, -2); eye(cx + 58, 566, 16, -3, -2);
  oMouth(cx + 38, 606, 9);
  blush(cx + 2, 598);
  line(cx - 40, 640, cx - 112, 664, 17, INK);                          // arm to cards
  line(cx - 40, 640, cx - 112, 664, 11, [250, 196, 64]);
  cards(cx - 138, 660, -0.5, false);
  circle(cx - 112, 664, 13, [250, 196, 64]); ring(cx - 112, 664, 13, 13, 4, INK);
})();

// Chips in the middle: somebody is winning, and it is not the cheese.
chipStack(430, 716, 5, RED);
chipStack(512, 730, 7, [52, 96, 200]);
chipStack(594, 716, 4, GOLD);
chipStack(352, 730, 3, [52, 96, 200]);
chipStack(672, 730, 3, RED);
circle(470, 688, 12, GOLD); ring(470, 688, 12, 12, 4, [196, 138, 30]); // loose coins
circle(556, 682, 12, GOLD); ring(556, 682, 12, 12, 4, [196, 138, 30]);

// Middle shelf under the table, then the crisper drawer with peeking carrots.
shelf(800);
rrect(512, 884, 300, 44, 16, INK, 1, 4);
rrect(512, 884, 300, 44, 16, [196, 226, 238], 0.92);
line(212, 884, 812, 884, 5, [140, 180, 205]);
rrect(512, 862, 70, 9, 8, [140, 180, 205]);
for (const cx of [300, 724]) {                                          // carrot tops
  line(cx, 852, cx - 16, 816, 9, [70, 160, 80]);
  line(cx, 852, cx + 4, 810, 9, [86, 182, 92]);
  line(cx, 852, cx + 20, 820, 9, [70, 160, 80]);
  poly([[cx - 17, 852], [cx + 17, 852], [cx, 896]], [244, 130, 52]);
  eye(cx - 7, 866, 6, 0, -2); eye(cx + 8, 866, 6, 0, -2);
}

// --- Little egg in front, back to us, cards fanned wide.
(function egg(): void {
  const cx = 512, cy = 838;
  ellipse(cx, cy + 66, 92, 18, [60, 100, 130], 0.45);
  ellipse(cx, cy, 84, 96, INK);
  ellipse(cx, cy, 76, 88, [255, 248, 232]);
  ellipse(cx - 26, cy - 30, 26, 40, WHITE, 0.7);
  line(cx - 70, cy + 20, cx - 128, cy - 34, 17, INK);                  // arms up
  line(cx - 70, cy + 20, cx - 128, cy - 34, 11, [255, 248, 232]);
  line(cx + 70, cy + 20, cx + 128, cy - 34, 17, INK);
  line(cx + 70, cy + 20, cx + 128, cy - 34, 11, [255, 248, 232]);
  cards(cx - 146, cy - 58, -0.55, false);
  cards(cx + 146, cy - 58, 0.55, true);
  // One sweat drop: the egg has seen the pickle's spare ace.
  poly([[cx + 92, cy - 92], [cx + 76, cy - 58], [cx + 108, cy - 58]], [110, 190, 240]);
  circle(cx + 92, cy - 58, 16, [110, 190, 240]);
  circle(cx + 86, cy - 64, 5, WHITE, 0.9);
})();

// Cold mist curling along the bottom, and a few sparkles in the light cone.
for (let i = 0; i < 26; i++) {
  const x = 170 + rnd() * 684, y = 880 + rnd() * 44;
  ellipse(x, y, 34 + rnd() * 46, 9 + rnd() * 8, WHITE, 0.10 + rnd() * 0.12);
}
for (let i = 0; i < 22; i++) {
  const x = 300 + rnd() * 424, y = 220 + rnd() * 420;
  const s = 4 + rnd() * 6;
  line(x - s, y, x + s, y, 3, [255, 240, 190], 0.75);
  line(x, y - s, x, y + s, 3, [255, 240, 190], 0.75);
}

// Door edge in the foreground, left: dark, with bottle silhouettes.
poly([[0, 0], [104, 0], [76, H], [0, H]], [16, 26, 48], 0.92);
poly([[104, 0], [118, 0], [90, H], [76, H]], [255, 226, 150], 0.5);
for (const [cx, base, w, h] of [[44, 470, 52, 150], [40, 760, 58, 170]] as [number, number, number, number][]) {
  rrect(cx, base - h / 2, w / 2, h / 2, 14, [30, 48, 78]);
  rrect(cx, base - h - 18, 11, 22, 5, [30, 48, 78]);
  rect(cx + w / 2 - 8, base - h + 18, cx + w / 2 - 2, base - 20, [255, 226, 150], 0.55);
}
rect(0, 470, 92, 482, [30, 48, 78]);
rect(0, 760, 88, 772, [30, 48, 78]);

// Vignette: the kitchen stays dark, the fridge glows.
each(0, 0, W - 1, H - 1, (x, y) => {
  const d = Math.hypot(x - 512, y - 512) / 760;
  if (d > 0.72) blend(x, y, [4, 8, 20], Math.min(0.55, (d - 0.72) * 1.1));
});

// ----------------------------------------------------------------- PNG encode
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePng(): Uint8Array {
  const stride = W * 3;
  const raw = new Uint8Array(H * (stride + 1));
  // Adaptive per-row filter (None/Sub/Up/Average/Paeth), scored by |signed byte|.
  for (let y = 0; y < H; y++) {
    const row = px.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? px.subarray((y - 1) * stride, y * stride) : null;
    let bestType = 0, bestScore = Infinity;
    const cand = new Uint8Array(stride);
    const best = new Uint8Array(stride);
    for (let f = 0; f <= 4; f++) {
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= 3 ? row[i - 3] : 0;
        const b = up ? up[i] : 0;
        const c = up && i >= 3 ? up[i - 3] : 0;
        let pred = 0;
        if (f === 1) pred = a;
        else if (f === 2) pred = b;
        else if (f === 3) pred = (a + b) >> 1;
        else if (f === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (row[i] - pred) & 0xff;
        cand[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; bestType = f; best.set(cand); }
    }
    raw[y * (stride + 1)] = bestType;
    raw.set(best, y * (stride + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const png = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { png.set(p, off); off += p.length; }
  return png;
}

// ---------------------------------------------------------------------- write
const png = encodePng();
if (png.length > 1048576) throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB gate`);

const dirs = [process.env.MAKEFUN_OUTPUT_DIR, process.env.OUTPUT_DIR, "/output", "output", "."]
  .filter((d): d is string => typeof d === "string" && d.length > 0);
let written = 0;
for (const dir of dirs) {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "entry.png"), png);
    written++;
  } catch {
    // A read-only working directory or a missing /output must not sink the run
    // as long as one destination accepted the image.
  }
}
if (written === 0) throw new Error("could not write entry.png anywhere");
console.log(`entry.png: ${W}x${H}, ${png.length} bytes, written to ${written} destination(s)`);
