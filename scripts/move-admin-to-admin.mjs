// Moves the owner admin from "/" to "/admin/..." in apps/web.
// Run from the repo root:   node scripts/move-admin-to-admin.mjs
// Safe to run once; it stops with a clear message if anything does not match.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const web = path.join(root, 'apps', 'web');
const from = path.join(web, 'app', '(admin)');
const to = path.join(web, 'app', 'admin');

if (!fs.existsSync(web)) throw new Error('Run this from the repository root (apps/web not found).');
if (!fs.existsSync(from)) {
  throw new Error(
    fs.existsSync(to)
      ? 'Already moved: apps/web/app/admin exists and (admin) does not.'
      : 'apps/web/app/(admin) not found.',
  );
}
if (fs.existsSync(to)) throw new Error('apps/web/app/admin already exists. Remove it first.');

// 1. Rename the folder (git mv keeps history; plain rename if this is not a git checkout).
try {
  execSync(`git mv "apps/web/app/(admin)" "apps/web/app/admin"`, { cwd: root, stdio: 'pipe' });
} catch {
  fs.renameSync(from, to);
}

const PAGES = 'credit|returns|shops|routes|products|web-orders|reports|users|settings';
const read = (f) => fs.readFileSync(path.join(web, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(web, f), s);
const problems = [];

/** Replace every match of `re`; record a problem if nothing matched. */
function edit(file, re, replacement, { optional = false } = {}) {
  const full = path.join(web, file);
  if (!fs.existsSync(full)) {
    if (!optional) problems.push(`${file}: file not found`);
    return;
  }
  const before = read(file);
  const after = before.replace(re, replacement);
  if (before === after) {
    if (!optional) problems.push(`${file}: nothing matched for ${re}`);
    return;
  }
  write(file, after);
}

// Page links only (href=...), never API paths like callApi('GET', '/shops?...').
const HREF = new RegExp(`(href(?:=\\{?|:\\s*))(['"\`])/(${PAGES})(?=[/?'"\`$])`, 'g');
const toAdmin = (_m, pre, q, page) => `${pre}${q}/admin/${page}`;

// 2. Login: go to /admin after signing in.
edit('app/login/login-form.tsx', /router\.replace\('\/'\)/, "router.replace('/admin')");
edit('app/login/page.tsx', /redirect\('\/'\)/, "redirect('/admin')");

// 3. Sidebar + old nav.
edit('app/admin/sidebar.tsx', new RegExp(`href: '/(${PAGES})'`, 'g'), "href: '/admin/$1'");
edit('app/admin/sidebar.tsx', /href: '\/'/, "href: '/admin'");
edit(
  'app/admin/sidebar.tsx',
  /href === '\/' \? pathname === '\/' : pathname\.startsWith\(href\)/,
  "href === '/admin' ? pathname === '/admin' : pathname.startsWith(href)",
);
edit('app/admin/admin-nav.tsx', new RegExp(`href: '/(${PAGES})'`, 'g'), "href: '/admin/$1'");
edit('app/admin/admin-nav.tsx', /href: '\/'/, "href: '/admin'");
edit(
  'app/admin/admin-nav.tsx',
  /href === '\/' \? pathname === '\/' : pathname\.startsWith\(href\)/,
  "href === '/admin' ? pathname === '/admin' : pathname.startsWith(href)",
);

// 4. Page title in the top bar.
edit('app/admin/top-header.tsx', new RegExp(`'/(${PAGES})(/claims)?':`, 'g'), "'/admin/$1$2':");
edit('app/admin/top-header.tsx', /'\/': 'Dashboard'/, "'/admin': 'Dashboard'");
edit('app/admin/top-header.tsx', /p !== '\/' &&/, "p !== '/admin' &&");

// 5. Links between admin pages.
for (const f of [
  'app/admin/credit/credit-view.tsx',
  'app/admin/credit/[shopId]/shop-ledger-view.tsx',
  'app/admin/returns/returns-view.tsx',
  'app/admin/returns/claims/claims-view.tsx',
  'app/admin/shops/shops-view.tsx',
  'app/admin/routes/routes-view.tsx',
  'lib/credit-widgets.tsx',
]) {
  edit(f, HREF, toAdmin);
}
edit(
  'app/admin/web-orders/web-orders-view.tsx',
  /href=\{s \? `\/web-orders\?status=\$\{s\}` : '\/web-orders'\}/,
  "href={s ? `/admin/web-orders?status=${s}` : '/admin/web-orders'}",
);

// 6. Keep the admin out of search engines.
edit(
  'app/admin/layout.tsx',
  /export default async function AdminLayout/,
  '// The owner admin is private: never list it in search results.\nexport const metadata = { robots: { index: false, follow: false } };\n\nexport default async function AdminLayout',
);

// 7. Tests and docs that mention the old folder or old URLs.
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.next') continue;
    const p = path.join(dir, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
edit('test/login-form.test.tsx', /toHaveBeenCalledWith\('\/'\)/, "toHaveBeenCalledWith('/admin')");
for (const f of walk(path.join(web, 'test'))) {
  let s = fs.readFileSync(f, 'utf8');
  let n = s.replaceAll('app/(admin)', 'app/admin');
  n = n.replace(/('|")\/(credit)(?=[/?'"`$])/g, (m, q, page) => `${q}/admin/${page}`); // link expectations only: API paths in these tests are not '/credit...'
  if (n !== s) fs.writeFileSync(f, n);
}
for (const f of [
  'docs/technology.md',
  'docs/foundation-guide.md',
  'README.md',
  'apps/web/README.md',
]) {
  const full = path.join(root, f);
  if (!fs.existsSync(full)) continue;
  let s = fs.readFileSync(full, 'utf8');
  s = s
    .replaceAll(
      'two route groups: `(admin)` and `(shop)`',
      'the owner admin under `/admin` and the public shop under `/` (`(shop)` route group)',
    )
    .replaceAll('`(admin)` route group', '`admin` folder (served at `/admin`)')
    .replaceAll('app/(admin)', 'app/admin')
    .replaceAll('(admin) and (shop) route groups', 'admin (at /admin) and (shop) route group')
    .replaceAll('in the `(admin)` route group', 'in the `admin` folder (served at `/admin`)')
    .replaceAll('The `(admin)` pages', 'The `admin` pages');
  fs.writeFileSync(full, s);
}

// 8. Tidy the formatting (long lines etc.). Skipped quietly if pnpm/prettier is not installed yet.
try {
  execSync('pnpm exec prettier --write "apps/web/**/*.{ts,tsx}"', { cwd: root, stdio: 'pipe' });
} catch {
  console.log('Note: run `pnpm format` before committing (prettier was not available).');
}

if (problems.length) {
  console.error('\nSome edits did not apply. Check these by hand:\n - ' + problems.join('\n - '));
  process.exitCode = 1;
} else {
  console.log('Done. Now run:  pnpm --filter web typecheck  and  pnpm --filter web test');
}
