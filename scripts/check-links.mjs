/* 本地链接检查：index.html / README.md 里指向仓库内文件的相对路径必须真实存在 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const errors = [];
const SKIP = /^(https?:|mailto:|tel:|#|\/\/)/i;
const SITE_ROOT_PREFIX = '/wechat-twu-bugs/';

function checkRefs(file, refs) {
  const base = dirname(file);
  refs.forEach((raw) => {
    const ref = raw.trim();
    if (!ref || SKIP.test(ref)) return;
    /* Pages 站点根路径：去掉前缀后映射到仓库根 */
    let target = ref;
    if (target.startsWith(SITE_ROOT_PREFIX)) {
      target = target.slice(SITE_ROOT_PREFIX.length) || './';
    }
    target = target.split('?')[0].split('#')[0];
    if (!target) return;
    const abs = resolve(base, target);
    if (!existsSync(abs)) errors.push(file + ' 引用了不存在的文件：' + ref);
  });
}

/* 1. HTML：href / src / content 里的 og:image 之类 */
const html = readFileSync('index.html', 'utf8');
const htmlRefs = [];
[...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].forEach((m) => htmlRefs.push(m[1]));
[...html.matchAll(/<meta[^>]+content="([^"]+\.(?:png|jpe?g|svg|webp))"[^>]*>/g)].forEach((m) => htmlRefs.push(m[1]));
checkRefs('index.html', htmlRefs);

/* 2. 404 页面同样检查一遍 */
checkRefs('404.html', [...readFileSync('404.html', 'utf8').matchAll(/\b(?:href|src)="([^"]+)"/g)].map((m) => m[1]));

/* 3. README 的 Markdown 链接（只要不是外链） */
const md = readFileSync('README.md', 'utf8');
checkRefs('README.md', [...md.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]));

if (errors.length) {
  errors.forEach((e) => console.error('✗ ' + e));
  process.exit(1);
}
console.log('本地链接检查通过');
