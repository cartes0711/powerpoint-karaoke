import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
for (const [n, s] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<body style="margin:0"><svg width="${s}" height="${s}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#ff5a36"/><rect x="16" y="20" width="68" height="44" rx="5" fill="#fbf4ea"/><circle cx="50" cy="40" r="11" fill="#14110f"/><rect x="45.5" y="48" width="9" height="34" rx="4.5" fill="#14110f"/></svg>`);
  await p.screenshot({ path: `public/${n}.png` });
}
await b.close();
