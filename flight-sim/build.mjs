// Bundles src/ into one self-contained index.html that runs by double-clicking (file://) or from any web server.
import * as esbuild from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
const watch = process.argv.includes('--watch');
const dev = watch || process.argv.includes('--dev');

const inlineHtml = {
  name: 'inline-html',
  setup(b) {
    b.onEnd(async (r) => {
      if (r.errors.length) return;
      const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
      const html = await readFile('src/index.template.html', 'utf8');
      const css = await readFile('src/ui/style.css', 'utf8');
      const out = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js);
      await writeFile('index.html', out);
      console.log(`index.html ${(out.length / 1024).toFixed(0)} KB`);
    });
  },
};
const opts = {
  entryPoints: ['src/main.js'], bundle: true, format: 'iife', target: 'es2022', write: false,
  minify: !dev, legalComments: 'none', charset: 'ascii', logLevel: 'info', plugins: [inlineHtml],
};
if (watch) await (await esbuild.context(opts)).watch();
else await esbuild.build(opts);
