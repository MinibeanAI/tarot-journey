#!/usr/bin/env node
/**
 * 把 xhs-minitool/src 打成小红书小工具离线 zip。
 * 图片从仓库 public/assets 压缩拷贝，不改现网站点。
 * 用法：node xhs-minitool/build.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const srcDir = path.join(here, 'src');
const publicAssets = path.join(repo, 'public', 'assets');
const dist = path.join(here, 'dist');
const zipPath = path.join(here, 'tarot-xhs-minitool.zip');

const ALLOWED = new Set(['.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.woff', '.woff2', '.json']);

function rm(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function ensureDir(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}

function splitTopArgs(input) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function fallbackCall(fn, args) {
  const parts = splitTopArgs(args);
  if (fn === 'clamp') return parts[1] || parts[0] || '0px';
  const plain = parts.find((p) => !/env\(/.test(p));
  return plain || parts[0] || '0px';
}

function expandInset(value) {
  const p = value.trim().split(/\s+/);
  let t;
  let r;
  let b;
  let l;
  if (p.length === 1) t = r = b = l = p[0];
  else if (p.length === 2) { t = b = p[0]; r = l = p[1]; }
  else if (p.length === 3) { t = p[0]; r = l = p[1]; b = p[2]; }
  else { t = p[0]; r = p[1]; b = p[2]; l = p[3]; }
  return `top:${t};right:${r};bottom:${b};left:${l};`;
}

function aspectHeight(body, ratio) {
  const raw = ratio.trim();
  let num = NaN;
  if (/^\d*\.?\d+$/.test(raw)) num = parseFloat(raw);
  else {
    const m = raw.match(/^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/);
    if (m) num = parseFloat(m[1]) / parseFloat(m[2]);
  }
  if (!num || num <= 0) return '';
  if (/width:\s*var\(--cw/.test(body)) return `height:calc(var(--cw, 100px) / ${num});`;
  const wm = body.match(/width:\s*(\d+(?:\.\d+)?)px/);
  if (wm) return `height:${Math.round((parseFloat(wm[1]) / num) * 100) / 100}px;`;
  return '';
}

function transformDecls(selector, body, extras) {
  let next = body.replace(/inset\s*:\s*([^;]+);/g, (_, v) => expandInset(v));
  next = next.replace(/aspect-ratio\s*:\s*([^;]+);/g, (full, ratio) => {
    const h = aspectHeight(next, ratio);
    return (h || '') + full;
  });
  next = next.replace(/([a-zA-Z-]+)\s*:\s*(min|max|clamp)\(([^;]*)\)/g, (full, prop, fn, args) => {
    const fb = fallbackCall(fn, args);
    return `${prop}:${fb};${prop}:${fn}(${args})`;
  });

  const display = next.match(/display\s*:\s*(inline-flex|flex|grid)/);
  const gap = next.match(/(^|[;{])\s*gap\s*:\s*([^;}]+)\s*;?/);
  if (display && gap) {
    const kind = display[1];
    const gapValue = gap[2].trim();
    if (kind === 'grid') {
      next = next.replace(/(^|[;{])\s*gap\s*:\s*([^;}]+)\s*;?/, `$1grid-gap:${gapValue};gap:${gapValue};`);
    } else {
      next = next.replace(/(^|[;{])\s*gap\s*:\s*([^;}]+)\s*;?/, '$1');
      const important = /!important/.test(gapValue);
      const length = gapValue.replace(/\s*!important/, '').trim();
      const col = /flex-direction\s*:\s*column/.test(next);
      const marginProp = col ? 'margin-top' : 'margin-left';
      const selectors = selector.split(',').map((s) => s.trim()).filter(Boolean);
      const child = selectors.map((s) => `${s} > * + *`).join(',');
      const gapSel = selectors.map((s) => `.xhs-flex-gap ${s}`).join(',');
      const childOff = selectors.map((s) => `.xhs-flex-gap ${s} > * + *`).join(',');
      if (length && length !== '0' && length !== '0px') {
        extras.push(`${child}{${marginProp}:${length};}`);
        extras.push(`${gapSel}{gap:${gapValue};}`);
        extras.push(`${childOff}{${marginProp}:0${important ? ' !important' : ''};}`);
      } else {
        extras.push(`${child}{margin-left:0;margin-top:0;}`);
      }
    }
  }
  return next;
}

function transformCss(css) {
  const extras = [];
  let text = css.replace(/:focus-visible/g, ':focus');
  function walk(input) {
    let result = '';
    let i = 0;
    while (i < input.length) {
      const open = input.indexOf('{', i);
      if (open < 0) {
        result += input.slice(i);
        break;
      }
      const head = input.slice(i, open);
      let depth = 1;
      let j = open + 1;
      while (j < input.length && depth) {
        if (input[j] === '{') depth++;
        else if (input[j] === '}') depth--;
        j++;
      }
      const body = input.slice(open + 1, j - 1);
      if (body.includes('{')) result += head + '{' + walk(body) + '}';
      else result += head + '{' + transformDecls(head.trim(), body, extras) + '}';
      i = j;
    }
    return result;
  }
  text = walk(text);
  if (extras.length) text += '\n/* chrome 61 flex gap fallback */\n' + extras.join('\n') + '\n';
  return text;
}

function referencedAssets(files) {
  const found = new Set();
  const re = /assets\/[A-Za-z0-9_./-]+\.(?:jpg|jpeg|png|woff2|woff|gif|webp|svg|json)/g;
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const matches = text.match(re) || [];
    matches.forEach((m) => found.add(m.replace(/^\.\//, '')));
  }
  const suits = ['wands', 'cups', 'swords', 'pentacles'];
  for (const suit of suits) {
    for (let n = 1; n <= 14; n++) {
      found.add('assets/card_' + suit + '_' + String(n).padStart(2, '0') + '.jpg');
    }
  }
  return [...found];
}

function compressImage(from, to) {
  ensureDir(to);
  const py = `
from PIL import Image
from pathlib import Path
src = Path(${JSON.stringify(from)})
dst = Path(${JSON.stringify(to)})
im = Image.open(src)
ext = dst.suffix.lower()
if ext in ('.jpg', '.jpeg'):
    im = im.convert('RGB')
    name = src.name
    if name.startswith('card_'):
        im.thumbnail((380, 760), Image.Resampling.LANCZOS)
        im.save(dst, 'JPEG', quality=44, optimize=True, progressive=True)
    elif name.startswith('theme_'):
        im.thumbnail((480, 480), Image.Resampling.LANCZOS)
        im.save(dst, 'JPEG', quality=46, optimize=True, progressive=True)
    else:
        im.thumbnail((720, 1280), Image.Resampling.LANCZOS)
        im.save(dst, 'JPEG', quality=46, optimize=True, progressive=True)
else:
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGBA')
    im.thumbnail((160, 160), Image.Resampling.LANCZOS)
    im.save(dst, 'PNG', optimize=True)
`;
  const run = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
  if (run.status !== 0) {
    console.error(run.stderr || run.stdout);
    throw new Error('image compress failed: ' + from);
  }
}

function copyFile(from, to) {
  ensureDir(to);
  fs.copyFileSync(from, to);
}

function main() {
  rm(dist);
  fs.mkdirSync(dist, { recursive: true });

  const html = fs.readFileSync(path.join(srcDir, 'index.html'), 'utf8');
  const css = transformCss(fs.readFileSync(path.join(srcDir, 'styles.css'), 'utf8'));
  fs.writeFileSync(path.join(dist, 'index.html'), html);
  fs.writeFileSync(path.join(dist, 'styles.css'), css);
  for (const name of ['app.js', 'ai.js', 'art-manifest.js', 'manifest-art.js', 'minor-pos.js']) {
    copyFile(path.join(srcDir, name), path.join(dist, name));
  }

  const assets = referencedAssets([
    path.join(dist, 'index.html'),
    path.join(dist, 'styles.css'),
    path.join(dist, 'app.js'),
    path.join(dist, 'ai.js'),
    path.join(dist, 'art-manifest.js'),
    path.join(dist, 'manifest-art.js'),
    path.join(dist, 'minor-pos.js'),
  ]);

  const missing = [];
  for (const rel of assets) {
    const from = path.join(publicAssets, rel.replace(/^assets\//, ''));
    const to = path.join(dist, rel);
    if (!fs.existsSync(from)) {
      missing.push(rel);
      continue;
    }
    const ext = path.extname(from).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') compressImage(from, to);
    else copyFile(from, to);
  }
  if (missing.length) {
    console.error('missing assets:\n' + missing.join('\n'));
    process.exit(1);
  }

  const bad = [];
  function scan(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) scan(p);
      else if (!ALLOWED.has(path.extname(ent.name).toLowerCase())) bad.push(path.relative(dist, p));
    }
  }
  scan(dist);
  if (bad.length) {
    console.error('disallowed files:\n' + bad.join('\n'));
    process.exit(1);
  }

  if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
  const zip = spawnSync('zip', ['-r', '-X', zipPath, '.' , '-x', '*.DS_Store'], { cwd: dist, encoding: 'utf8' });
  if (zip.status !== 0) {
    console.error(zip.stderr || zip.stdout);
    process.exit(zip.status || 1);
  }
  const size = fs.statSync(zipPath).size;
  const files = walkCount(dist);
  console.log(`zip ${zipPath} ${size} bytes, ${files} files`);
}

function walkCount(dir) {
  let n = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) n += walkCount(path.join(dir, ent.name));
    else n++;
  }
  return n;
}

main();
