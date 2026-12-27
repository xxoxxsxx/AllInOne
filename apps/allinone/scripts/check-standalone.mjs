// 在 apps/allinone 运行 pnpm build 后执行 node scripts/check-standalone.mjs。
import assert from "node:assert/strict";
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

const root = ".next/standalone";
const configs = ["categories.json", "tools.json"];
assert.deepEqual(readdirSync(root).sort(), [".next", "config", "node_modules", "package.json", "server.js"]);
assert.deepEqual(readdirSync(`${root}/config`).sort(), configs);
for (const file of configs) {
  assert.ok(readFileSync(`${root}/config/${file}`).equals(readFileSync(`config/${file}`)), `配置不一致: ${file}`);
}

// 指向依赖目录的内部链接也会破坏 JS 加载。逐个对照编译产物，覆盖未触发的动态导入。
for (const entry of readdirSync('.next/server/chunks', { recursive: true, withFileTypes: true })) {
  if (!entry.name.endsWith('.js')) continue;
  const src = path.join(entry.parentPath, entry.name);
  const dest = path.join(root, src);
  assert.ok(entry.isFile() && lstatSync(dest).isFile(), `服务端 chunk 必须是普通文件: ${dest}`);
  assert.ok(readFileSync(src).equals(readFileSync(dest)), `服务端 chunk 与编译结果不一致: ${dest}`);
}

// 只放行与数据目录同名的已编译路由，静态资源和实际数据目录仍须检查。
const compiledRoutes = new Set([
  ".next/server/app/backups",
  ".next/server/app/filmlog/attachments",
  ".next/server/app/reminders/attachments",
]);
for (const dir of [root, ".next/static", "public"]) {
  const base = realpathSync(dir) + path.sep;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const relative = path.relative(dir, file).split(path.sep).join("/");
    if (entry.isSymbolicLink()) {
      assert.ok(!relative.startsWith('.next/server/'), `服务端产物出现错误链接: ${file}`);
      assert.ok(realpathSync(file).startsWith(base), `符号链接越界: ${file}`);
    }
    assert.doesNotMatch(entry.name, /^(?:\.env.*|\.npmrc|\.git|.*\.(?:db|sqlite3?)(?:-.*)?|.*\.(?:pem|key|p12|pfx|sql|bak))$/i, file);
    if (/^(?:data|attachments|uploads|backups)$/i.test(entry.name)) {
      assert.ok(dir === root && entry.isDirectory() && compiledRoutes.has(relative), file);
    }
  }
}

for (const file of [
  `${root}/server.js`, `${root}/.next/BUILD_ID`, `${root}/.next/server/instrumentation.js`,
  `${root}/.next/server/app/backups/page.js`,
  `${root}/node_modules/better-sqlite3/build/Release/better_sqlite3.node`,
  "public/framelab/index.html", "public/qrlab/index.html", "public/collage/index.html",
  "public/ui/theme.css", "public/ui/theme.js", "public/ui/controls.css", "public/stocks-assets/favicon.svg",
  "public/favicon.ico", "public/app-192.png", "public/app-512.png",
]) {
  const stat = statSync(file);
  assert.ok(stat.isFile() && stat.size > 0, `运行文件缺失或为空: ${file}`);
}
assert.ok(readdirSync(".next/static/chunks").some(name => name.endsWith(".js")), "缺少前端 JS");
console.log("standalone、静态资源和工具配置检查通过");
