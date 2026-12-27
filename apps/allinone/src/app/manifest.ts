import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '我的工具箱 · AllInOne', short_name: '工具箱', lang: 'zh-CN',
    start_url: '/', scope: '/', display: 'standalone', background_color: '#f6f8fc', theme_color: '#375cda',
    icons: [192, 512].map(size => ({ src: `/app-${size}.png`, sizes: `${size}x${size}`, type: 'image/png' })),
    shortcuts: [
      { name: '新建提醒', url: '/reminders?create=reminder' },
      { name: '登记入金', url: '/funding?create=transfer' },
      { name: '二维码工具', url: '/qrlab/index.html' },
    ],
  };
}
