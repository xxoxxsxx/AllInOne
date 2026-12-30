// 工具配置与校验脚本共用的图标白名单。所有路径使用 24 × 24 描边网格。
export const ICONS: Record<string, string> = {
  key: "M9.3 10.7a6 6 0 1 1 4 4L11 17H8v3H3v-3ZM16.5 7.5h.1",
  chart: "M3 18l6-7 4 4 8-10m-6 0h6v6",
  wallet: "M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6m18 6h-5a2 2 0 0 0 0 4h5",
  image: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-5 5 5M13 8a1 1 0 1 0 2 0 1 1 0 0 0-2 0Z",
  camera: "M4 7h3l2-3h6l2 3h3q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2Zm4 6a4 4 0 1 0 8 0 4 4 0 1 0-8 0Z",
  collage: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Zm5 0v18m0-11h11",
  film: "M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM7 3v18M17 3v18M3 8h4m10 0h4M3 16h4m10 0h4M3 12h18",
  box: "M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5",
  qrcode: "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM14 14h3v3h-3zM21 14v2m-7 5h2m4-2v2h1",
  map: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15m6-12v15",
  idcard: "M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2Zm2 5a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM5 16q3-4 6 0m3-6h5m-5 4h3",
  notebook: "M6 3h12q2 0 2 2v14q0 2-2 2H6q-2 0-2-2V5q0-2 2-2Zm2 0v18m3-13h6m-6 4h4",
  bell: "M5 10a7 7 0 0 1 14 0v3l2 4H3l2-4Zm5 10q2 2 4 0",
  dashboard: "M3 3h7v10H3zM14 3h7v6h-7zM3 17h7v4H3zM14 13h7v8h-7z",
  pulse: "M2 12h5l3-9 4 18 3-9h5",
  sliders: "M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z",
  send: "M3 10 21 3l-7 18-3-8Zm8 3L21 3",
  search: "M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0Zm12 5 6 6",
  calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm3-3v6m8-6v6M3 11h18",
  star: "m12 2 3 6.5 7 .9-5.1 5 .9 7-5.8-3.3-5.8 3.3.9-7L2 9.4l7-.9Z",
  arrow: "M6 18 18 6M6 6h12v12",
  chevron: "m9 6 6 6-6 6",
  panel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm4 0v16",
  menu: "M3 5h18M3 12h18M3 19h18",
  close: "M5 5l14 14M5 19 19 5",
  eye: "M2 12q10-15 20 0-10 15-20 0Zm7 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z",
  shield: "M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6",
  check: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm5 0 3 3 5-6",
};

export const ICON_IDS: string[] = Object.keys(ICONS);
export const DEFAULT_ICON = "box";
