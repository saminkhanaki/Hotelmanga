// Renders the HTML snippets in a jobs file to PNG with headless Chromium (playwright).
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); const b = await chromium.launch(); const p = await b.newPage();
  for (const j of jobs) { await p.setViewportSize({ width: j.w, height: j.h }); await p.setContent(j.html); await p.waitForTimeout(150);
    await p.screenshot({ path: j.out, omitBackground: j.transparent }); }
  await b.close();
})();
