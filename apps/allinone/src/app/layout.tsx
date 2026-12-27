import type { Metadata } from "next";
import { Sidebar } from "@/components/sidebar";
import { loadCatalog } from "@/lib/tools";
import "./globals.css";
import "./portal.css";
import "./workbench.css";
import "./commands.css";

export const metadata: Metadata = {
  title: "我的工具箱",
  icons: {
    icon: [
      { url: "/favicon.ico", type: "image/x-icon", sizes: "16x16 32x32 48x48" },
      { url: "/icon.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: "/app-192.png",
  },
  description: "个人工具聚合站点：业务管理、金融监控与图片创作工具的统一入口。",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { tools, categories } = loadCatalog();
  return (
    <html lang="zh-CN" data-theme="system" suppressHydrationWarning>
      <head>
        {/* 隐私遮罩不依赖外部资源，主题和背景与独立工具共用。 */}
        <script dangerouslySetInnerHTML={{ __html: `try{document.documentElement.dataset.privacy=String(localStorage.getItem('allinone:v1:privacy')==='true')}catch{}` }} />
        <script src="/ui/theme.js" />
      </head>
      <body>
        <div className="portal-shell">
          <Sidebar tools={tools} categories={categories} />
          <div className="portal-content ui-kit">{children}</div>
        </div>
      </body>
    </html>
  );
}
