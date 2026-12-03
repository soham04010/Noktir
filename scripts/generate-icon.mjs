import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const SIZE = 256;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function mixChannel(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function blendPixel(buf, idx, r, g, b, alpha) {
  const a = clamp01(alpha);
  buf[idx] = mixChannel(buf[idx], r, a);
  buf[idx + 1] = mixChannel(buf[idx + 1], g, a);
  buf[idx + 2] = mixChannel(buf[idx + 2], b, a);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp01(((px - x1) * dx + (py - y1) * dy) / lenSq);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Signed distance to a regular pointy-top hexagon centered at (cx, cy) with radius R.
 */
function sdHexagon(px, py, cx, cy, r) {
  const x = Math.abs(px - cx);
  const y = Math.abs(py - cy);
  const k1 = 0.866025404; // sqrt(3)/2
  const k2 = 0.5;
  const d = Math.max(k1 * x + k2 * y, y) - r;
  return d;
}

/**
 * Renders Noktir's original emblem:
 * - Outer faceted obsidian shield-hexagon (Network Privacy Firewall)
 * - Inner split Vault ring (Encrypted storage that opens only for your key)
 * - 3-node Knowledge Constellation triangle:
 *   Top Apex (Emerald: Vault), Bottom-Left (Blue: Search), Bottom-Right (Violet: Ghost)
 */
function renderNoktirEmblemPng() {
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  const cx = 128;
  const cy = 128;

  // Constellation vertices
  const topNode = { x: 128, y: 74, r: 12, color: [52, 211, 153] };      // Emerald (Vault)
  const leftNode = { x: 84, y: 158, r: 11, color: [88, 166, 255] };     // Blue (Search)
  const rightNode = { x: 172, y: 158, r: 11, color: [167, 139, 250] };  // Violet (Ghost)
  const nodes = [topNode, leftNode, rightNode];

  const edges = [
    [topNode, leftNode, [70, 188, 204]],
    [topNode, rightNode, [110, 175, 202]],
    [leftNode, rightNode, [128, 152, 252]],
  ];

  for (let y = 0; y < SIZE; y += 1) {
    const rowStart = y * (SIZE * 4 + 1);
    raw[rowStart] = 0;

    for (let x = 0; x < SIZE; x += 1) {
      const idx = rowStart + 1 + x * 4;
      const hexDist = sdHexagon(x + 0.5, y + 0.5, cx, cy, 102);

      if (hexDist > 1.5) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Smooth outer anti-aliased edge alpha
      const outerAlpha = clamp01(1.5 - hexDist);

      // Base deep midnight obsidian gradient
      const gradT = y / SIZE;
      raw[idx] = mixChannel(15, 24, gradT);
      raw[idx + 1] = mixChannel(18, 30, gradT);
      raw[idx + 2] = mixChannel(28, 46, gradT);
      raw[idx + 3] = Math.round(outerAlpha * 255);

      // Subtle inner ambient glow behind constellation
      const centerDist = Math.hypot(x - cx, y - cy);
      if (centerDist < 90) {
        const glow = Math.pow(1 - centerDist / 90, 2) * 0.24;
        blendPixel(raw, idx, 88, 166, 255, glow);
      }

      // Faceted hexagon border stroke
      if (hexDist > -5 && hexDist <= 1) {
        const rimAlpha = clamp01(1 - Math.abs(hexDist + 2) / 3);
        blendPixel(raw, idx, 72, 118, 184, rimAlpha * 0.85);
      }

      // Inner Split Vault Aperture Ring (radius ~80, broken cleanly at top-right & bottom)
      const ringDist = Math.abs(centerDist - 78);
      if (ringDist < 5) {
        const angle = Math.atan2(y - cy, x - cx); // -PI..PI
        const inGapTopRight = angle > -0.75 && angle < -0.15;
        const inGapBottom = angle > 1.25 && angle < 1.88;
        if (!inGapTopRight && !inGapBottom) {
          const strokeAlpha = clamp01(1 - (ringDist - 2.2) / 2.2) * 0.72;
          blendPixel(raw, idx, 96, 140, 210, strokeAlpha);
        }
      }

      // Constellation connecting edges
      for (const [a, b, col] of edges) {
        const dSeg = distToSegment(x + 0.5, y + 0.5, a.x, a.y, b.x, b.y);
        if (dSeg < 4.2) {
          const lineAlpha = clamp01(1 - (dSeg - 2.0) / 2.0) * 0.88;
          blendPixel(raw, idx, col[0], col[1], col[2], lineAlpha);
        }
      }

      // Three glowing pillar nodes + crisp dark core cutout (keyhole-eye motif)
      for (const n of nodes) {
        const dn = Math.hypot(x + 0.5 - n.x, y + 0.5 - n.y);
        if (dn < n.r + 7) {
          // Soft outer halo
          const halo = clamp01(1 - dn / (n.r + 7)) * 0.35;
          blendPixel(raw, idx, n.color[0], n.color[1], n.color[2], halo);
        }
        if (dn < n.r + 1) {
          const circleAlpha = clamp01(n.r + 1 - dn);
          blendPixel(raw, idx, n.color[0], n.color[1], n.color[2], circleAlpha);
        }
        if (dn < 4.2) {
          const innerAlpha = clamp01(4.2 - dn);
          blendPixel(raw, idx, 16, 20, 30, innerAlpha);
        }
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function wrapPngInIco(pngBuf) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);

  const entry = Buffer.alloc(16);
  entry[0] = 0;
  entry[1] = 0;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12);

  return Buffer.concat([header, entry, pngBuf]);
}

const outDir = resolve('assets');
mkdirSync(outDir, { recursive: true });
const png = renderNoktirEmblemPng();
const ico = wrapPngInIco(png);
writeFileSync(resolve(outDir, 'icon.png'), png);
writeFileSync(resolve(outDir, 'icon.ico'), ico);
console.log('Generated original Noktir Shield-Constellation assets/icon.png and assets/icon.ico.');
