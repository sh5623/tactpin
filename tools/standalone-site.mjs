// Export the local landing page with no network dependencies. Preserve icon license notices.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const destination = process.argv[2];
if (!destination || !destination.endsWith('.html')) throw Error('Pass an unused path ending in .html.');
const read = (name) => readFileSync(new URL('../site/' + name, import.meta.url), 'utf8');

const scripts = [];
const html = read('index.html')
  .replace(/<link rel="stylesheet" href="\.\/style\.css"\s*\/?>/, () => '<style>\n' + read('style.css') + '</style>')
  .replace(/<script src="\.\/(orbit|app)\.js" defer><\/script>/g, (_, name) => {
    scripts.push('<script>\n' + read(name + '.js') + '\n</script>');
    return '';
  })
  .replace('</body>', () => scripts.join('\n') + '\n</body>');
if (scripts.length !== 2 || !html.includes('<style>') || /<script src=|rel="stylesheet"/.test(html)) {
  throw Error('Unexpected site assets. Check the standalone exporter before distributing this file.');
}
writeFileSync(resolve(destination), html, { flag: 'wx' });
