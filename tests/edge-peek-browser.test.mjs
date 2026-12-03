import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { compileBrowserModule as compile } from './browser-module-loader.mjs';

const adapter = await compile(new URL('../client/web.ts', import.meta.url));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {}),
});

try {
  for (const layout of ['wide', 'legacy', 'compact']) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    const modern = layout !== 'legacy';
    try {
      await page.setContent(`
        <style>
          body { margin: 0 }
          #shell { display: flex; height: 700px; position: relative }
          [id^="agent-list-gesture-host-"] { width: 240px; flex: none }
          .collapsed-overlay { position: absolute; inset: 0; width: auto !important; pointer-events: none }
          main { flex: 1 }
          header { display: flex; justify-content: space-between; padding: 0 12px }
          #titlebar-slot { position: absolute; right: 0; z-index: 1 }
          #explorer-placeholder { display: inline-block; width: 32px }
          #header-actions { display: flex }
          [id^="file-explorer-gesture-host-"] { width: 280px; flex: none }
        </style>
        <div id="shell" ${modern ? `data-testid="${layout}-shell"` : ''}>
          ${modern ? '<div id="titlebar-slot"><button data-testid="workspace-explorer-toggle" aria-expanded="false">Explorer</button></div>' : ''}
          <aside id="agent-list-gesture-host-test" ${modern ? 'class="collapsed-overlay"' : 'hidden'}>
            <div data-testid="sidebar-project-workspace-list-scroll">
              <div data-testid="sidebar-workspace-row-test">Workspace</div>
            </div>
            ${modern ? '' : '<div data-testid="left-sidebar-resize-handle"></div>'}
          </aside>
          <main>
            <header data-testid="composer-dock-header">
              <div><button data-testid="menu-button" aria-expanded="false">Menu</button></div>
              <div id="header-actions">
                <button id="header-action">Changes</button>
                ${modern ? '<span id="explorer-placeholder"></span>' : '<button data-testid="workspace-explorer-toggle" aria-expanded="false">Explorer</button>'}
              </div>
            </header>
          </main>
          <aside id="file-explorer-gesture-host-test" hidden>
            <div data-testid="workspace-explorer-sidebar">Files</div>
          </aside>
        </div>
      `);
      await page.evaluate(({ modern }) => {
        const left = document.getElementById('agent-list-gesture-host-test');
        const right = document.getElementById('file-explorer-gesture-host-test');
        for (const [testId, panel] of [['menu-button', left], ['workspace-explorer-toggle', right]]) {
          const toggle = document.querySelector(`[data-testid="${testId}"]`);
          toggle.addEventListener('click', () => {
            const open = toggle.getAttribute('aria-expanded') === 'false';
            // Let the dock and its rows commit a few frames before the
            // expanded control catches up, as separate host commits can.
            if (modern && panel === left && open) {
              setTimeout(() => toggle.setAttribute('aria-expanded', 'true'), 90);
            } else {
              toggle.setAttribute('aria-expanded', String(open));
            }
            if (modern && panel === left) {
              const handle = panel.querySelector('[data-testid="left-sidebar-resize-handle"]');
              if (open) {
                panel.classList.remove('collapsed-overlay');
                const resize = document.createElement('div');
                resize.dataset.testid = 'left-sidebar-resize-handle';
                panel.append(resize);
              } else {
                handle.remove();
                panel.classList.add('collapsed-overlay');
              }
            } else {
              panel.hidden = !open;
            }
            if (modern && panel === right) {
              document.getElementById('explorer-placeholder').style.display = open ? 'none' : '';
            }
            // Read layout in the host commit, before a MutationObserver can
            // mark the newly opened width owner or undo a one-frame reflow.
            window.commitWidth = document.querySelector('main').getBoundingClientRect().width;
          });
        }
      }, { modern });
      await page.addScriptTag({ type: 'module', content: `
        import { installMotion } from '${adapter}';
        window.disposeMotion = installMotion();
      ` });
      await page.waitForFunction(() => window.disposeMotion);

      if (layout === 'compact') {
        for (const x of [2, 998]) {
          await page.mouse.move(x, 300);
          await page.waitForTimeout(300);
          assert.equal(await page.locator('body').getAttribute('data-native-polish-peek-phase'), null);
        }
        continue;
      }

      for (const [side, x, testId] of [['left', 2, 'menu-button'], ['right', 998, 'workspace-explorer-toggle']]) {
        const toggle = page.getByTestId(testId);
        const body = page.locator('body');
        const trigger = page.locator(`[data-native-polish-peek-trigger="${side}"]`);
        assert.equal(await trigger.evaluate(el => getComputedStyle(el).pointerEvents), 'auto', `${layout} ${side} gutter is ready`);
        const anchor = page.locator('#header-action');
        const actionX = (await anchor.boundingBox()).x;
        if (modern && side === 'left') {
          await page.evaluate(() => {
            const row = document.querySelector('[data-testid="sidebar-workspace-row-test"]');
            const panel = row.closest('aside');
            window.cascadeFrames = new Promise(resolve => {
              const samples = [];
              const start = performance.now();
              function sample(now) {
                // The collapsed host occupies the entire layout but does
                // not paint its content.
                if (panel.className !== 'collapsed-overlay' && panel.getBoundingClientRect().right > 1 &&
                    panel.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
                  samples.push(Number(getComputedStyle(row).opacity));
                }
                if (now - start < 700) requestAnimationFrame(sample);
                else resolve(samples);
              }
              requestAnimationFrame(sample);
            });
          });
        }
        await page.mouse.move(x, 300);
        await page.waitForFunction(() => document.body.dataset.nativePolishPeekPhase === 'open');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
        assert.equal(await page.evaluate(() => window.commitWidth), 1000, 'the canvas keeps its width in the opening commit');
        assert.equal(await page.locator(`[data-native-polish-peek-owner="${side}"]`).evaluate(el => getComputedStyle(el).position), 'fixed');
        assert.equal((await anchor.boundingBox()).x, actionX, 'header actions keep their positions');
        if (modern && side === 'left') {
          const samples = await page.evaluate(() => window.cascadeFrames);
          assert.ok(samples.length > 5 && samples.some(value => value < 0.99), 'workspace row participates in the cascade');
          assert.ok(samples.every((value, index) => !index || value >= samples[index - 1] - 0.01),
            `workspace row must fade in without flashing: ${samples.join(', ')}`);
        }
        if (side === 'left') await page.keyboard.press('Escape');
        else await page.mouse.move(500, 300);
        await page.waitForFunction(() => !document.body.hasAttribute('data-native-polish-peek'));
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        assert.equal(await page.evaluate(() => window.commitWidth), 1000, 'the canvas keeps its width in the closing commit');
        assert.equal(await page.locator('[data-native-polish-peek-owner]').count(), 0);
        assert.equal(await page.locator('[data-native-polish-peek-titlebar-slot]').count(), 0);
        await page.mouse.move(500, 300);

        if (modern && side === 'right') {
          await page.mouse.move(x, 300);
          await page.waitForFunction(() => document.body.dataset.nativePolishPeekPhase === 'open');
          await toggle.click();
          assert.equal(await body.getAttribute('data-native-polish-peek-phase'), null, 'the titlebar toggle hands off the preview');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await page.evaluate(() => window.commitWidth), 720, 'the regular dock takes layout width');
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        }
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
