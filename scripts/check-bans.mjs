#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const WEB_SRC = join(ROOT, 'apps', 'web', 'src');
const WEB_HTML = join(ROOT, 'apps', 'web', 'index.html');
const TOKENS_CSS = join(WEB_SRC, 'styles', 'tokens.css');

const violations = [];

function walk(dir) {
  const entries = readdirSync(dir);
  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...walk(full));
    } else if (st.isFile() && /\.(ts|tsx|css|html)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}]/u;
const GRADIENT_RE = /gradient\s*\(/i;
const BACKDROP_RE = /backdrop-filter/i;
const BLUR_RE = /filter\s*:\s*blur/i;
const COLOUR_LITERAL_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\s*\(|hsla?\s*\(/i;

function checkFile(filePath) {
  const rel = relative(ROOT, filePath).replaceAll('\\', '/');
  const content = readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const isTokens = resolve(filePath) === resolve(TOKENS_CSS);
  const isHtml = resolve(filePath) === resolve(WEB_HTML);

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    if (GRADIENT_RE.test(line)) {
      violations.push(`${rel}:${lineNo}: banned gradient()`);
    }
    if (BACKDROP_RE.test(line)) {
      violations.push(`${rel}:${lineNo}: banned backdrop-filter`);
    }
    if (BLUR_RE.test(line)) {
      violations.push(`${rel}:${lineNo}: banned filter: blur`);
    }
    if (EMOJI_RE.test(line)) {
      violations.push(`${rel}:${lineNo}: banned emoji character`);
    }
    if (!isTokens && !isHtml && COLOUR_LITERAL_RE.test(line)) {
      // Allow SVG URL or data:image if no hex/rgb/hsl, wait: check carefully
      violations.push(`${rel}:${lineNo}: colour literal outside styles/tokens.css (${line.trim()})`);
    }
  });
}

const filesToCheck = [WEB_HTML, ...walk(WEB_SRC)];
for (const f of filesToCheck) {
  checkFile(f);
}

// Also verify no external http/https URLs in built CSS/HTML or source (except wa.me share links or localhost/docs)
// Actually check no external stylesheet/font/script CDN links in index.html
const htmlContent = readFileSync(WEB_HTML, 'utf8');
if (/https?:\/\//i.test(htmlContent)) {
  violations.push('apps/web/index.html: external URL found in index.html');
}

if (violations.length > 0) {
  console.error('Ban check failed:\n' + violations.map((v) => '  - ' + v).join('\n'));
  process.exit(1);
}

console.log(`Ban check passed (${filesToCheck.length} files checked).`);
