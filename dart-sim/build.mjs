// Bundles the game into ONE self-contained index.html that runs from file:// with no server or network.
import { build, context } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const dev = process.argv.includes('--dev');
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) || 'index.html';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', target: 'es2021', minify: !dev, write: false, legalComments: 'none', define: { 'process.env.NODE_ENV': '"production"' } });
let js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const css = readFileSync('src/style.css', 'utf8');
const html = readFileSync('src/index.template.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
writeFileSync(out, html);
console.log(`${out}  ${(html.length / 1024).toFixed(0)} KB`);
