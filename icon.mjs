import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
for (const [n, s] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<body style="margin:0"><svg width="${s}" height="${s}" viewBox="0 0 512 512"><rect width="512" height="512" fill="#1f2fe6"/>
<g transform="translate(20 34) rotate(-38 210 190) scale(1.02)"><path d="M150 230H270L246 800H174Z" fill="#0b1163"/><path d="M222 230H270L246 800H222Z" fill="#070b45"/><circle cx="210" cy="140" r="118" fill="#ff6fb1"/><path d="M210 22A118 118 0 0 1 210 258A190 190 0 0 0 210 22Z" fill="#e24d92"/><path d="M112 74H308M94 118H326M94 162H326M112 206H308" stroke="#0b1163" stroke-width="8"/><rect x="118" y="222" width="184" height="36" rx="18" fill="#ffe14a"/></g></svg>`);
  await p.screenshot({ path: `public/${n}.png` });
}
await b.close();
