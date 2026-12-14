#!/usr/bin/env node
// Generates a unique SVG cover image per post into src/assets/og/ and, for posts
// without an `ogImage`, adds the frontmatter line pointing at it. Idempotent:
// SVGs are regenerated from the title and file name, and existing `ogImage`
// values are never touched.
//
// Usage: node scripts/generate-og-svgs.mjs
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, extname, join, relative, dirname } from "node:path";

const POSTS = "src/content/posts";
const OUT = "src/assets/og";

// Catppuccin Mocha
const BG = "#1e1e2e";
const PANEL = "#181825";
const TEXT = "#cdd6f4";
const ACCENTS = [
  "#cba6f7", // mauve
  "#fab387", // peach
  "#89b4fa", // blue
  "#a6e3a1", // green
  "#f5c2e7", // pink
  "#94e2d5", // teal
  "#f9e2af", // yellow
  "#f38ba8", // red
];

const W = 1200;
const H = 630;

function hash(str) {
  let h = 2166136261;
  for (const c of str) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = s =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!e.name.startsWith("_")) yield* walk(p);
    } else if (/\.mdx?$/.test(e.name) && !e.name.startsWith("_")) {
      yield p;
    }
  }
}

function splitFrontmatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/);
  return m ? { fm: m[1], end: m[0].length - m[2].length - 3 } : null;
}

function titleOf(fm) {
  const m = fm.match(/^title:\s*(.*)$/m);
  if (!m) return null;
  let t = m[1].trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    t = t.slice(1, -1);
  }
  return t;
}

function wrap(title, maxChars, maxLines) {
  const lines = [];
  let line = "";
  for (const word of title.split(/\s+/)) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? line + " " + word : word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/.{0,2}$/, "") + "…";
    return kept;
  }
  return lines;
}

// Decorative motifs. They fill the whole canvas; a panel covers the middle.
const motifs = [
  function orbits(r, [c1, c2, c3]) {
    const cx = 200 + r() * 800;
    const cy = 100 + r() * 430;
    const out = [];
    for (let i = 0; i < 9; i++) {
      const color = [c1, c2, c3][i % 3];
      out.push(
        `<circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${60 + i * 55}" fill="none" stroke="${color}" stroke-width="${(2 + r() * 4).toFixed(1)}" opacity="${(0.55 - i * 0.04).toFixed(2)}" />`
      );
    }
    for (let i = 0; i < 6; i++) {
      out.push(
        `<circle cx="${(r() * W).toFixed(0)}" cy="${(r() * H).toFixed(0)}" r="${(6 + r() * 14).toFixed(0)}" fill="${[c1, c2, c3][i % 3]}" opacity="0.7" />`
      );
    }
    return out;
  },
  function waves(r, [c1, c2, c3]) {
    const out = [];
    for (let i = 0; i < 12; i++) {
      const y = 20 + i * 52;
      const amp = 14 + r() * 34;
      const len = 160 + r() * 220;
      const phase = r() * len;
      let d = `M ${-phase.toFixed(0)} ${y}`;
      for (let x = -phase; x < W + len; x += len) {
        d += ` q ${(len / 4).toFixed(0)} ${-amp.toFixed(0)} ${(len / 2).toFixed(0)} 0 t ${(len / 2).toFixed(0)} 0`;
      }
      out.push(
        `<path d="${d}" fill="none" stroke="${[c1, c2, c3][i % 3]}" stroke-width="${(2 + r() * 3).toFixed(1)}" opacity="${(0.25 + r() * 0.4).toFixed(2)}" />`
      );
    }
    return out;
  },
  function grid(r, [c1, c2, c3]) {
    const out = [];
    const size = 60;
    for (let gy = 0; gy < H / size; gy++) {
      for (let gx = 0; gx < W / size; gx++) {
        const v = r();
        if (v < 0.55) continue;
        const color = [c1, c2, c3][Math.floor(r() * 3)];
        const s = size - 14;
        out.push(
          v > 0.9
            ? `<circle cx="${gx * size + size / 2}" cy="${gy * size + size / 2}" r="${s / 2}" fill="${color}" opacity="0.5" />`
            : `<rect x="${gx * size + 7}" y="${gy * size + 7}" width="${s}" height="${s}" rx="8" fill="${color}" opacity="${(0.15 + r() * 0.35).toFixed(2)}" />`
        );
      }
    }
    return out;
  },
  function blobs(r, [c1, c2, c3]) {
    const out = [];
    for (let i = 0; i < 7; i++) {
      const color = [c1, c2, c3][i % 3];
      const cx = r() * W;
      const cy = r() * H;
      const rx = 90 + r() * 220;
      const ry = 70 + r() * 160;
      out.push(
        `<ellipse cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" rx="${rx.toFixed(0)}" ry="${ry.toFixed(0)}" fill="${color}" opacity="${(0.18 + r() * 0.2).toFixed(2)}" transform="rotate(${(r() * 180).toFixed(0)} ${cx.toFixed(0)} ${cy.toFixed(0)})" />`
      );
    }
    for (let i = 0; i < 40; i++) {
      out.push(
        `<circle cx="${(r() * W).toFixed(0)}" cy="${(r() * H).toFixed(0)}" r="${(1.5 + r() * 3).toFixed(1)}" fill="${TEXT}" opacity="0.35" />`
      );
    }
    return out;
  },
];

function svgFor(name, title) {
  const seed = hash(name);
  const r = rng(seed);
  const shuffled = [...ACCENTS].sort(() => r() - 0.5);
  const colors = shuffled.slice(0, 3);
  const motif = motifs[seed % motifs.length](r, colors);

  const long = title.length > 48;
  const size = long ? 48 : title.length > 28 ? 56 : 68;
  const lines = wrap(title, Math.floor(900 / (size * 0.6)), 3);
  const lineH = size * 1.25;
  const startY = H / 2 - ((lines.length - 1) * lineH) / 2 + size * 0.33;
  const tspans = lines
    .map(
      (l, i) =>
        `<text x="600" y="${(startY + i * lineH).toFixed(0)}" text-anchor="middle" font-size="${size}" font-weight="700" fill="${TEXT}">${esc(l)}</text>`
    )
    .join("\n    ");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <rect width="${W}" height="${H}" fill="${BG}" />
  <g>
    ${motif.join("\n    ")}
  </g>
  <rect x="90" y="165" width="1020" height="300" rx="24" fill="${PANEL}" fill-opacity="0.82" stroke="${colors[0]}" stroke-opacity="0.8" stroke-width="3" />
  <g font-family="ui-monospace, 'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace">
    ${tspans}
  </g>
</svg>
`;
}

mkdirSync(OUT, { recursive: true });
let generated = 0;
let linked = 0;
for (const file of walk(POSTS)) {
  const src = readFileSync(file, "utf8");
  const parts = splitFrontmatter(src);
  if (!parts) continue;
  const title = titleOf(parts.fm);
  if (!title) continue;

  const hasOgImage = /^ogImage:/m.test(parts.fm);
  const name = basename(file, extname(file));
  const svgPath = join(OUT, `${name}.svg`);

  if (hasOgImage && !existsAsOurs(parts.fm, name)) continue;

  writeFileSync(svgPath, svgFor(name, title));
  generated++;

  if (!hasOgImage) {
    const rel = relative(dirname(file), svgPath).split("\\").join("/");
    // parts.end is the index of the closing `---`, which starts its own line
    const next =
      src.slice(0, parts.end) + `ogImage: ${rel}\n` + src.slice(parts.end);
    writeFileSync(file, next);
    linked++;
  }
}

// A post whose ogImage already points at a generated SVG keeps being refreshed.
function existsAsOurs(fm, name) {
  return new RegExp(`^ogImage:\\s*\\S*assets/og/${name}\\.svg\\s*$`, "m").test(
    fm
  );
}

process.stdout.write(
  `Generated ${generated} SVG(s), added ogImage to ${linked} post(s).\n`
);
