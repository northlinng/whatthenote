import { build } from 'esbuild';
import fs from 'node:fs';
import crypto from 'node:crypto';
fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('public', 'dist', { recursive: true });
await build({ entryPoints: ['src/main.js'], bundle: true, format: 'esm', splitting: false, minify: true, target: ['safari16', 'chrome110', 'firefox115'], outfile: 'dist/app.js' });
fs.mkdirSync('dist/fonts', { recursive: true });
const fontFiles = ['onest', 'literata', 'jetbrains-mono'].flatMap((f) => ['cyrillic', 'latin'].map((sub) => {
  const name = `${f}-${sub}-wght-normal.woff2`;
  // курсив нужен только сайту-книге, в офлайн-кэш приложения он не идёт
  if (f === 'literata') fs.mkdirSync('dist/fonts', { recursive: true }), fs.copyFileSync(`node_modules/@fontsource-variable/${f}/files/${f}-${sub}-wght-italic.woff2`, `dist/fonts/${f}-${sub}-wght-italic.woff2`);
  fs.copyFileSync(`node_modules/@fontsource-variable/${f}/files/${name}`, `dist/fonts/${name}`);
  return name;
}));
let katexCss = fs.readFileSync('node_modules/katex/dist/katex.min.css', 'utf8').replace(/,url\(fonts\/[^)]+\.(woff|ttf)\) format\("(woff|truetype)"\)/g, '').replace(/url\(fonts\//g, 'url(/fonts/');
for (const name of fs.readdirSync('node_modules/katex/dist/fonts').filter((n) => n.endsWith('.woff2'))) { fs.copyFileSync(`node_modules/katex/dist/fonts/${name}`, `dist/fonts/${name}`); fontFiles.push(name); }
fs.writeFileSync('dist/app.css', `${fs.readFileSync('src/app.css', 'utf8')}\n${katexCss}`);
const hash = crypto.createHash('sha256').update(fs.readFileSync('dist/app.js')).update(fs.readFileSync('dist/app.css')).update(fs.readFileSync('dist/index.html')).digest('hex').slice(0, 10);
fs.writeFileSync('dist/sw.js', fs.readFileSync('dist/sw.js', 'utf8').replace('__VERSION__', hash).replace('/*__FONTS__*/', fontFiles.map((n) => `, '/fonts/${n}'`).join('')));
console.log('build', hash);
