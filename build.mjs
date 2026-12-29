// Bundle the dependency-free app for offline distribution. Keep the content
// security policy restrictive by allowing only these exact inline blocks.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const css = read('style.css');
const js = [read('guard.js'), read('app.js')].join('\n');
const hash = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
const html = read('index.html')
  .replace("script-src 'self'", 'script-src ' + hash(js))
  .replace("style-src 'self'", 'style-src ' + hash(css))
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + css + '</style>')
  .replace(/<script defer src="guard.js"><\/script>\s*<script defer src="app.js"><\/script>/, '')
  .replace('</body>', () => '<script>' + js + '</script>\n</body>');
if (/<(?:script [^>]*src=|link rel="stylesheet")/i.test(html) || !html.includes(js) || !html.includes(css))
  throw new Error('Review the template before building a release.');
const target = process.argv[2] || 'join-total-guard.html';
writeFileSync(target, html, { flag: 'wx' });
console.log('Saved', target);
