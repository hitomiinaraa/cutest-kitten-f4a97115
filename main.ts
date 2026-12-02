// Quiet light settles over the workbench before the day begins.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const WIDTH = 1024;
const HEIGHT = 1024;
const SCALE = 2;
const SW = WIDTH * SCALE;
const SH = HEIGHT * SCALE;
const pixels = new Float32Array(SW * SH * 4);

function clamp(value, low = 0, high = 1) {
  return Math.max(low, Math.min(high, value));
}

function mix(a, b, t) {
  return a + (b - a) * clamp(t);
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function rgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function blendColor(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

function paintValue(paint, nx = 0, ny = 0, d = 0) {
  const value = typeof paint === "function" ? paint(nx, ny, d) : paint;
  return typeof value === "string" ? rgb(value) : value;
}

function putPixel(x, y, color, alpha) {
  if (x < 0 || y < 0 || x >= SW || y >= SH || alpha <= 0) return;
  const i = (y * SW + x) * 4;
  const a = clamp(alpha);
  pixels[i] = mix(pixels[i], color[0], a);
  pixels[i + 1] = mix(pixels[i + 1], color[1], a);
  pixels[i + 2] = mix(pixels[i + 2], color[2], a);
  pixels[i + 3] = 255;
}

function coverage(distance, feather) {
  return 1 - smoothstep(-feather / 2, feather / 2, distance);
}

function fillBackground() {
  const top = rgb("#fff8ea");
  const middle = rgb("#ffe9c8");
  const bottom = rgb("#ffd3a1");
  const glow = rgb("#fffdf4");
  for (let y = 0; y < SH; y++) {
    const oy = y / SCALE;
    for (let x = 0; x < SW; x++) {
      const ox = x / SCALE;
      const vertical = oy / HEIGHT;
      let color = vertical < 0.55
        ? blendColor(top, middle, vertical / 0.55)
        : blendColor(middle, bottom, (vertical - 0.55) / 0.45);
      const dx = (ox - 512) / 620;
      const dy = (oy - 360) / 520;
      const glowAmount = clamp(1 - Math.sqrt(dx * dx + dy * dy)) * 0.34;
      color = blendColor(color, glow, glowAmount);
      const i = (y * SW + x) * 4;
      pixels[i] = color[0];
      pixels[i + 1] = color[1];
      pixels[i + 2] = color[2];
      pixels[i + 3] = 255;
    }
  }
}

function ellipse(cx, cy, rx, ry, paint, alpha = 1, feather = 3) {
  const scx = cx * SCALE;
  const scy = cy * SCALE;
  const srx = rx * SCALE;
  const sry = ry * SCALE;
  const pad = feather * SCALE + 2;
  const x0 = Math.max(0, Math.floor(scx - srx - pad));
  const x1 = Math.min(SW - 1, Math.ceil(scx + srx + pad));
  const y0 = Math.max(0, Math.floor(scy - sry - pad));
  const y1 = Math.min(SH - 1, Math.ceil(scy + sry + pad));
  const minRadius = Math.min(srx, sry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x + 0.5 - scx) / srx;
      const ny = (y + 0.5 - scy) / sry;
      const d = Math.sqrt(nx * nx + ny * ny);
      const distance = (d - 1) * minRadius;
      const a = alpha * coverage(distance, feather * SCALE);
      if (a > 0) putPixel(x, y, paintValue(paint, nx, ny, d), a);
    }
  }
}

function segmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : clamp(((px - x1) * dx + (py - y1) * dy) / length2);
  const qx = x1 + dx * t;
  const qy = y1 + dy * t;
  return Math.hypot(px - qx, py - qy);
}

function pointInPolygon(px, py, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i][0];
    const yi = points[i][1];
    const xj = points[j][0];
    const yj = points[j][1];
    const crosses = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function polygon(points, paint, alpha = 1, feather = 3) {
  const scaled = points.map(([x, y]) => [x * SCALE, y * SCALE]);
  const xs = scaled.map((p) => p[0]);
  const ys = scaled.map((p) => p[1]);
  const pad = feather * SCALE + 2;
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad));
  const x1 = Math.min(SW - 1, Math.ceil(Math.max(...xs) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - pad));
  const y1 = Math.min(SH - 1, Math.ceil(Math.max(...ys) + pad));
  const cx = xs.reduce((sum, value) => sum + value, 0) / xs.length;
  const cy = ys.reduce((sum, value) => sum + value, 0) / ys.length;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let nearest = Infinity;
      for (let i = 0, j = scaled.length - 1; i < scaled.length; j = i++) {
        nearest = Math.min(nearest, segmentDistance(px, py, scaled[j][0], scaled[j][1], scaled[i][0], scaled[i][1]));
      }
      const signed = pointInPolygon(px, py, scaled) ? -nearest : nearest;
      const a = alpha * coverage(signed, feather * SCALE);
      if (a > 0) putPixel(x, y, paintValue(paint, (px - cx) / 220, (py - cy) / 220, nearest / 220), a);
    }
  }
}

function capsule(x1, y1, x2, y2, width, paint, alpha = 1, feather = 2.5) {
  const sx1 = x1 * SCALE;
  const sy1 = y1 * SCALE;
  const sx2 = x2 * SCALE;
  const sy2 = y2 * SCALE;
  const radius = (width * SCALE) / 2;
  const pad = radius + feather * SCALE + 2;
  const x0 = Math.max(0, Math.floor(Math.min(sx1, sx2) - pad));
  const x1b = Math.min(SW - 1, Math.ceil(Math.max(sx1, sx2) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(sy1, sy2) - pad));
  const y1b = Math.min(SH - 1, Math.ceil(Math.max(sy1, sy2) + pad));
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      const distance = segmentDistance(x + 0.5, y + 0.5, sx1, sy1, sx2, sy2) - radius;
      const a = alpha * coverage(distance, feather * SCALE);
      if (a > 0) putPixel(x, y, paintValue(paint), a);
    }
  }
}

function quadPoint(p0, p1, p2, t) {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
  ];
}

function strokeQuad(p0, p1, p2, width, paint, alpha = 1, feather = 2.5) {
  let previous = p0;
  const steps = 28;
  for (let i = 1; i <= steps; i++) {
    const current = quadPoint(p0, p1, p2, i / steps);
    capsule(previous[0], previous[1], current[0], current[1], width, paint, alpha, feather);
    previous = current;
  }
}

function furPaint(lightHex, deepHex, warmHex) {
  const light = rgb(lightHex);
  const deep = rgb(deepHex);
  const warm = rgb(warmHex);
  return (nx, ny, d) => {
    let color = blendColor(light, deep, clamp(d * 0.72 + (ny + 1) * 0.11));
    color = blendColor(color, warm, clamp((0.35 - ny) * 0.22));
    return color;
  };
}

function drawEye(cx, cy, side) {
  ellipse(cx, cy + 7, 67, 82, "#7c3c1d", 0.16, 7);
  ellipse(cx, cy, 62, 78, (nx, ny, d) => {
    const amber = blendColor(rgb("#c47a2e"), rgb("#5a2a0e"), clamp(d * 0.85 + (ny + 1) * 0.12));
    return blendColor(amber, rgb("#2a1308"), clamp((d - 0.72) * 1.4));
  }, 1, 3);
  ellipse(cx, cy + 2, 27, 52, "#120806", 1, 3);
  ellipse(cx - 20, cy - 29, 16, 16, "#ffffff", 0.96, 2);
  ellipse(cx + 17, cy + 20, 7, 7, "#ffffff", 0.88, 2);
  strokeQuad([cx - 52, cy - 58], [cx, cy - 82], [cx + 52, cy - 58], 8, "#5d2b12", 0.48, 3);
  capsule(cx + side * 56, cy - 43, cx + side * 76, cy - 56, 6, "#5d2b12", 0.55, 2);
  capsule(cx + side * 60, cy - 25, cx + side * 79, cy - 29, 5, "#5d2b12", 0.42, 2);
}

function drawPaw(cx, cy, flip) {
  ellipse(cx, cy + 8, 92, 58, "#b85d2d", 0.18, 8);
  ellipse(cx, cy, 88, 56, furPaint("#ffd9a8", "#f3a35f", "#fff0cf"), 1, 3);
  ellipse(cx - flip * 18, cy - 10, 48, 30, "#fff3d8", 0.5, 8);
  capsule(cx - 28, cy + 12, cx - 28, cy + 34, 6, "#c46a35", 0.42, 2);
  capsule(cx, cy + 14, cx, cy + 38, 6, "#c46a35", 0.42, 2);
  capsule(cx + 28, cy + 12, cx + 28, cy + 34, 6, "#c46a35", 0.42, 2);
}

function drawYarnBall() {
  strokeQuad([704, 858], [612, 928], [510, 878], 10, "#e94f78", 0.82, 3);
  strokeQuad([510, 878], [458, 842], [522, 812], 9, "#e94f78", 0.72, 3);
  ellipse(772, 804, 104, 100, "#b83a5f", 0.2, 10);
  ellipse(770, 795, 101, 98, (nx, ny, d) => {
    let color = blendColor(rgb("#ff9db4"), rgb("#e94f78"), clamp(d * 0.78 + (ny + 1) * 0.1));
    return blendColor(color, rgb("#ffd1dc"), clamp((0.2 - nx - ny) * 0.22));
  }, 1, 3);
  strokeQuad([690, 758], [770, 718], [850, 762], 11, "#ffd1dc", 0.78, 3);
  strokeQuad([686, 820], [772, 858], [854, 816], 11, "#ffd1dc", 0.68, 3);
  strokeQuad([720, 710], [756, 798], [728, 882], 10, "#c93a62", 0.42, 3);
  strokeQuad([822, 712], [788, 800], [824, 880], 10, "#c93a62", 0.4, 3);
  strokeQuad([694, 788], [770, 760], [848, 792], 9, "#ffffff", 0.34, 3);
  ellipse(735, 752, 28, 18, "#ffffff", 0.34, 8);
}

function drawKitten() {
  ellipse(512, 884, 402, 98, "#f6c58d", 0.48, 10);
  ellipse(512, 878, 330, 76, "#ffe2b8", 0.5, 10);
  ellipse(512, 888, 310, 54, "#b96a3a", 0.16, 12);

  ellipse(150, 190, 72, 72, "#ffffff", 0.16, 18);
  ellipse(872, 238, 54, 54, "#ffffff", 0.14, 16);
  ellipse(842, 132, 26, 26, "#ffffff", 0.16, 10);

  strokeQuad([330, 842], [188, 858], [224, 728], 58, "#f39a52", 1, 4);
  ellipse(224, 728, 34, 34, "#f39a52", 1, 4);
  capsule(222, 786, 274, 800, 12, "#d96f32", 0.3, 3);
  capsule(214, 748, 264, 752, 11, "#d96f32", 0.24, 3);

  const earPaint = furPaint("#ffc07a", "#ee8a43", "#ffd9a8");
  polygon([[298, 292], [360, 92], [482, 244]], earPaint, 1, 3);
  polygon([[726, 292], [664, 92], [542, 244]], earPaint, 1, 3);
  polygon([[334, 258], [368, 146], [438, 240]], (nx, ny) => blendColor(rgb("#ffc2cf"), rgb("#ff8fab"), clamp((ny + 1) / 2)), 1, 3);
  polygon([[690, 258], [656, 146], [586, 240]], (nx, ny) => blendColor(rgb("#ffc2cf"), rgb("#ff8fab"), clamp((ny + 1) / 2)), 1, 3);

  ellipse(512, 758, 272, 214, furPaint("#ffb56f", "#ef8b45", "#ffd9a8"), 1, 4);
  ellipse(512, 742, 154, 158, "#fff1d6", 0.96, 5);
  ellipse(292, 560, 82, 76, "#f7a65c", 1, 4);
  ellipse(732, 560, 82, 76, "#f7a65c", 1, 4);
  ellipse(512, 430, 310, 265, furPaint("#ffc07a", "#f28c45", "#ffe0ae"), 1, 4);

  polygon([[238, 548], [292, 568], [246, 594]], "#f7a65c", 0.9, 3);
  polygon([[786, 548], [732, 568], [778, 594]], "#f7a65c", 0.9, 3);
  ellipse(420, 318, 126, 72, "#ffffff", 0.15, 14);
  ellipse(512, 664, 190, 54, "#c96a35", 0.12, 12);

  strokeQuad([512, 188], [512, 226], [512, 272], 19, "#d96f32", 0.34, 3);
  strokeQuad([428, 202], [446, 240], [458, 280], 17, "#d96f32", 0.3, 3);
  strokeQuad([596, 202], [578, 240], [566, 280], 17, "#d96f32", 0.3, 3);
  strokeQuad([358, 248], [384, 278], [404, 312], 15, "#d96f32", 0.24, 3);
  strokeQuad([666, 248], [640, 278], [620, 312], 15, "#d96f32", 0.24, 3);
  capsule(300, 430, 350, 446, 12, "#d96f32", 0.18, 3);
  capsule(724, 430, 674, 446, 12, "#d96f32", 0.18, 3);

  ellipse(470, 565, 82, 56, "#fff3d8", 0.94, 5);
  ellipse(554, 565, 82, 56, "#fff3d8", 0.94, 5);
  ellipse(512, 604, 72, 44, "#fff3d8", 0.9, 5);
  ellipse(330, 566, 58, 31, "#ff8fab", 0.36, 9);
  ellipse(694, 566, 58, 31, "#ff8fab", 0.36, 9);
  ellipse(330, 562, 34, 18, "#ffb3c1", 0.28, 8);
  ellipse(694, 562, 34, 18, "#ffb3c1", 0.28, 8);

  drawEye(404, 455, -1);
  drawEye(620, 455, 1);

  polygon([[486, 534], [538, 534], [512, 564]], "#f47f9b", 1, 3);
  ellipse(512, 540, 25, 14, "#ff9db4", 1, 3);
  ellipse(502, 535, 8, 5, "#ffd1dc", 0.8, 2);
  strokeQuad([512, 562], [500, 586], [470, 578], 7, "#7a3b2e", 0.92, 2.5);
  strokeQuad([512, 562], [524, 586], [554, 578], 7, "#7a3b2e", 0.92, 2.5);

  strokeQuad([452, 552], [382, 534], [302, 528], 5, "#8a6a55", 0.55, 2);
  strokeQuad([452, 574], [382, 582], [306, 590], 5, "#8a6a55", 0.5, 2);
  strokeQuad([458, 596], [394, 622], [330, 644], 5, "#8a6a55", 0.42, 2);
  strokeQuad([572, 552], [642, 534], [722, 528], 5, "#8a6a55", 0.55, 2);
  strokeQuad([572, 574], [642, 582], [718, 590], 5, "#8a6a55", 0.5, 2);
  strokeQuad([566, 596], [630, 622], [694, 644], 5, "#8a6a55", 0.42, 2);

  drawYarnBall();
  drawPaw(404, 850, -1);
  drawPaw(622, 846, 1);
}

function downsample() {
  const out = new Uint8Array(WIDTH * HEIGHT * 4);
  const area = SCALE * SCALE;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let yy = 0; yy < SCALE; yy++) {
        for (let xx = 0; xx < SCALE; xx++) {
          const i = ((y * SCALE + yy) * SW + (x * SCALE + xx)) * 4;
          r += pixels[i];
          g += pixels[i + 1];
          b += pixels[i + 2];
        }
      }
      const o = (y * WIDTH + x) * 4;
      out[o] = Math.round(r / area);
      out[o + 1] = Math.round(g / area);
      out[o + 2] = Math.round(b / area);
      out[o + 3] = 255;
    }
  }
  return out;
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function encodePng(rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(WIDTH, 0);
  ihdr.writeUInt32BE(HEIGHT, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(HEIGHT * (1 + WIDTH * 4));
  for (let y = 0; y < HEIGHT; y++) {
    const row = y * (1 + WIDTH * 4);
    raw[row] = 0;
    raw.set(rgba.subarray(y * WIDTH * 4, (y + 1) * WIDTH * 4), row + 1);
  }
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

fillBackground();
drawKitten();
mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", encodePng(downsample()));
