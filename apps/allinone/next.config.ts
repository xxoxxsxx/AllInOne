import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: {
    "/*": ["./config/tools.json", "./config/categories.json"],
  },
  // public 和 .next/static 由镜像单独复制。仅排除项目源码，保留依赖及编译后的路由。
  outputFileTracingExcludes: {
    "/*": [
      "./{data,attachments,uploads,backups,public,src,scripts,tests,coverage}/**/*",
      "./{Dockerfile,*.config.*,tsconfig.*,next-env.d.ts,pnpm-*.yaml}",
      "./**/*.{db,sqlite,sqlite3}{,-wal,-shm,-journal}",
      "./**/{.env*,.npmrc,*.pem,*.key,*.p12,*.pfx,*.sql,*.bak}",
    ],
  },
  compiler: {
    async runAfterProductionCompile({ projectDir, distDir }) {
      // Next 直接复制这两个文件，绕过了 outputFileTracingExcludes。
      for (const name of [".env", ".env.production"]) {
        if (existsSync(path.join(projectDir, name))) {
          throw new Error(`Next 会将 ${name} 复制到 standalone，请改用环境变量或 .env.local`);
        }
      }
      // Next 16 的 instrumentation 追踪清单不经过路由排除规则。
      // 调度器只需要已编译的 chunks 和依赖，数据库及附件由运行时提供。
      const manifest = path.join(distDir, "server/instrumentation.js.nft.json");
      const trace = JSON.parse(await readFile(manifest, "utf8"));
      trace.files = trace.files.filter((file: string) => {
        const absolute = path.resolve(path.dirname(manifest), file);
        return absolute.startsWith(distDir + path.sep) ||
          absolute.startsWith(path.join(projectDir, "node_modules") + path.sep);
      });
      await writeFile(manifest, JSON.stringify(trace));
    },
  },
  // 附件批量上传最多 30MB，额外预留 multipart 开销；业务层逐文件校验。
  experimental: {
    serverActions: {
      bodySizeLimit: "35mb",
    },
  },
  // public/framelab 是静态目录，Next 不解析目录 index：把入口重写到 index.html。
  async rewrites() {
    return [
      { source: "/framelab", destination: "/framelab/index.html" },
      { source: "/framelab/", destination: "/framelab/index.html" },
      { source: "/qrlab", destination: "/qrlab/index.html" },
      { source: "/qrlab/", destination: "/qrlab/index.html" },
      { source: "/collage", destination: "/collage/index.html" },
      { source: "/collage/", destination: "/collage/index.html" },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
