import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { compileBrowserModule as compile } from './browser-module-loader.mjs';

const adapter = await compile(new URL('../client/web.ts', import.meta.url));
const preferences = await compile(new URL('../client/preferences.ts', import.meta.url));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {}),
});
try {
  const page = await browser.newPage();
  const marker = (id) => `
    <div data-history-row-id="${id}">
      <div data-testid="provider-switch-marker" style="display:flex;flex-direction:column;padding:8px;gap:8px">
        <div><button data-testid="provider-switch-marker-toggle">Switched from Claude to Codex</button></div>
      </div>
    </div>`;
  await page.setContent(`
    <div data-testid="agent-chat-scroll" style="height:300px;overflow:auto">
      <div data-testid="agent-chat-timeline">
        ${marker('provider_switch:past:1')}
        <div data-history-row-id="old"><div data-testid="assistant-message">Earlier reply</div></div>
      </div>
    </div>
    <div id="composer">
      <div data-testid="staged-provider-switch-banner">Restored choice<button data-testid="cancel-staged-provider-switch">Cancel</button></div>
      <button data-testid="composer-diff-stat-pill">+3 −1</button>
      <div data-testid="message-input-root"><textarea></textarea></div>
    </div>`);
  await page.addScriptTag({ type: 'module', content: `
    import { installMotion } from '${adapter}';
    import { defaults, setPreferences } from '${preferences}';
    setPreferences({ ...defaults, edgePeek: false, elasticScroll: false });
    window.disposeMotion = installMotion();
    window.setPreferences = setPreferences;
    window.defaults = defaults;
  ` });
  const chat = page.getByTestId('agent-chat-scroll');
  const history = page.locator('[data-history-row-id="provider_switch:past:1"]');
  const live = page.locator('[data-history-row-id="provider_switch:pending:message-42"]');
  const bubble = page.locator('[data-history-row-id="message-42"]');
  await page.waitForFunction(() => typeof window.disposeMotion === 'function');
  assert.equal(await history.evaluate(el => el.getAnimations().length), 0, 'restored notices stay still');
  await page.waitForFunction(() => !document.querySelector('[data-testid="agent-chat-scroll"]').hasAttribute('data-native-polish-hydrating'));
  await page.evaluate(({ switchRow }) => {
    window.entrances = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const id = this.getAttribute('data-history-row-id');
      if (id && frames[0].opacity === 0) window.entrances.push(id);
      return animate.call(this, frames, options);
    };
    document.querySelector('[data-testid="agent-chat-timeline"]').insertAdjacentHTML('beforeend', switchRow +
      '<div data-history-row-id="message-42"><div data-testid="user-message" aria-busy="true">Try the new model</div></div>');
  }, { switchRow: marker('provider_switch:pending:message-42') });
  assert.deepEqual(await page.evaluate(() => window.entrances), ['provider_switch:pending:message-42', 'message-42'],
    'the optimistic switch and submitted bubble enter together before Working arrives');
  await live.evaluate(el => {
    // Paseo upgrades the optimistic marker in place when context arrives.
    const wrapper = el.querySelector('[data-testid="provider-switch-marker"]');
    const toggle = wrapper.querySelector('button');
    const sheet = document.createElement('style');
    sheet.id = 'unistyles-web';
    document.head.append(sheet);
    toggle.addEventListener('click', () => {
      const existing = wrapper.querySelector('[data-testid="provider-switch-marker-details"]');
      if (existing) {
        existing.remove();
        sheet.textContent = '';
        return;
      }
      const details = document.createElement('div');
      details.setAttribute('data-testid', 'provider-switch-marker-details');
      details.id = 'switch-details';
      details.className = 'unistyles_switchdetails';
      details.textContent = 'Context transferred';
      sheet.textContent = '.unistyles_switchdetails{height:64px;background:rgb(40,40,40)}';
      wrapper.append(details);
    });
  });
  await bubble.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.deepEqual(await page.evaluate(() => window.entrances), ['provider_switch:pending:message-42', 'message-42'],
    'authoritative context does not replay the entrances');

  const wrapper = live.getByTestId('provider-switch-marker');
  const collapsedHeight = await wrapper.evaluate(el => el.offsetHeight);
  const toggle = live.getByTestId('provider-switch-marker-toggle');
  const details = live.getByTestId('provider-switch-marker-details');
  await toggle.click();
  const heights = el => el.getAnimations().flatMap(animation => animation.effect.getKeyframes().map(frame => frame.height)).filter(Boolean);
  const opening = await wrapper.evaluate(heights);
  assert.equal(opening[0], `${collapsedHeight}px`, 'opens from the collapsed height');
  assert.ok(parseFloat(opening[1]) > collapsedHeight, 'slides down to the expanded height');
  await wrapper.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const expandedHeight = await wrapper.evaluate(el => el.offsetHeight);
  assert.equal(await details.count(), 1);

  await toggle.focus();
  await toggle.press('Enter');
  const closing = await wrapper.evaluate(heights);
  assert.deepEqual(closing, [`${expandedHeight}px`, `${collapsedHeight}px`], 'slides back up on keyboard activation');
  assert.equal(await details.count(), 0, 'the host removes its details immediately');
  const copy = wrapper.locator('[data-native-polish-ghost]');
  assert.equal(await copy.getAttribute('aria-hidden'), 'true');
  assert.equal(await copy.getAttribute('inert'), '');
  assert.equal(await copy.getAttribute('id'), null);
  assert.equal(await copy.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(40, 40, 40)');
  assert.equal(await toggle.evaluate(el => document.activeElement === el), true);
  await wrapper.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.equal(await copy.count(), 0);
  assert.equal(await page.locator('style[data-native-polish-style="exit"]').count(), 0);
  assert.equal(await wrapper.evaluate(el => el.style.overflow), '');

  const composer = page.locator('#composer');
  const banner = composer.getByTestId('staged-provider-switch-banner');
  assert.equal(await banner.evaluate(el => el.getAnimations().length), 0, 'a restored choice stays still');
  const stageSwitch = () => composer.evaluate(async el => {
    el.querySelector('[data-testid="staged-provider-switch-banner"]')?.remove();
    const banner = document.createElement('div');
    banner.dataset.testid = 'staged-provider-switch-banner';
    banner.innerHTML = 'Switching to Claude on next message<button data-testid="cancel-staged-provider-switch">Cancel</button>';
    banner.querySelector('button').addEventListener('click', () => banner.remove());
    el.prepend(banner);
    await Promise.resolve();
    const animation = banner.getAnimations()[0];
    animation?.pause();
    return animation?.effect.getKeyframes().map(({ translate }) => Number.parseFloat(translate.split(' ')[1] ?? '0')) ?? [];
  });
  const input = composer.locator('textarea');
  const diffPill = composer.getByTestId('composer-diff-stat-pill');
  await diffPill.evaluate(el => el.remove());
  assert.equal(await page.locator('body > [data-native-polish-ghost]').count(), 0, 'the diff pill does not get a banner exit');
  await input.focus();
  assert.deepEqual(await stageSwitch(), [14, 0], 'a staged choice rises into place');
  await banner.evaluate(el => {
    const animation = el.getAnimations()[0];
    animation.currentTime = animation.effect.getTiming().duration * 0.7;
  });
  assert.ok(await banner.evaluate(el => parseFloat(getComputedStyle(el).translate.split(' ')[1]) < 0),
    'the banner briefly overshoots before settling');
  await banner.evaluate(async el => {
    const animation = el.getAnimations()[0];
    animation.finish();
    await animation.finished;
    el.firstChild.textContent = 'Switching to Codex on next message';
  });
  assert.equal(await banner.evaluate(el => el.getAnimations().length), 0, 'updating the label does not replay the entrance');
  assert.equal(await input.evaluate(el => document.activeElement === el), true);
  await banner.evaluate(el => {
    const sheet = document.querySelector('#unistyles-web').sheet;
    sheet.insertRule('@media all { .unistyles_livebanner { background-color: rgb(60, 70, 80); flex-direction: row; } }');
    el.classList.add('unistyles_livebanner');
    el.querySelector('button').addEventListener('click', () => sheet.deleteRule(sheet.cssRules.length - 1));
  });
  const bannerBox = await banner.boundingBox();
  await banner.getByTestId('cancel-staged-provider-switch').click();
  const bannerExit = page.locator('body > [data-native-polish-ghost]');
  assert.equal(await banner.count(), 0, 'the host removes the banner immediately');
  assert.equal(await bannerExit.getAttribute('aria-hidden'), 'true');
  assert.equal(await bannerExit.getAttribute('inert'), '');
  assert.equal(await bannerExit.locator('[data-testid], [id]').count(), 0);
  assert.equal(await bannerExit.evaluate(el => el.textContent.includes('Codex')), true, 'the exit uses the updated label');
  assert.equal(await bannerExit.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(60, 70, 80)',
    'the exit keeps dynamically inserted stylesheet rules');
  const exitBox = await bannerExit.boundingBox();
  assert.ok(Math.abs(exitBox.x - bannerBox.x) < 1 && Math.abs(exitBox.y - bannerBox.y) < 8, 'the exit starts at the banner');
  assert.deepEqual(await bannerExit.evaluate(el => el.getAnimations()[0].effect.getKeyframes().map(frame => Number.parseFloat(frame.translate.split(' ')[1] ?? '0'))), [0, 14]);
  await bannerExit.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.equal(await bannerExit.count(), 0, 'the exit is removed after it finishes');
  assert.equal(await page.locator('style[data-native-polish-style="exit"]').count(), 0);

  await stageSwitch();
  await banner.evaluate(el => el.getAnimations()[0].finish());
  await input.focus();
  await composer.evaluate(el => el.querySelector('textarea').addEventListener('keydown', event => {
    if (event.key === 'Enter') el.querySelector('[data-testid="staged-provider-switch-banner"]').remove();
  }, { once: true }));
  await input.press('Enter');
  assert.equal(await bannerExit.count(), 1, 'sending also slides the banner out');
  await bannerExit.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await stageSwitch();
  await composer.evaluate(el => {
    const restored = el.cloneNode(true);
    el.replaceWith(restored);
  });
  assert.equal(await banner.evaluate(el => el.getAnimations().length), 0, 'mounting a composer does not replay the entrance');
  await page.evaluate(() => window.setPreferences({ ...window.defaults, messages: false }));
  assert.deepEqual(await stageSwitch(), [], 'New messages can disable the staged choice entrance');
  await banner.getByTestId('cancel-staged-provider-switch').click();
  assert.equal(await bannerExit.count(), 0, 'New messages can disable the staged choice exit');

  await page.evaluate(() => window.setPreferences({ ...window.defaults, timeline: false }));
  await toggle.click();
  assert.equal(await details.count(), 1);
  assert.deepEqual(await wrapper.evaluate(heights), []);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => window.setPreferences(window.defaults));
  assert.deepEqual(await stageSwitch(), [], 'Reduce Motion disables the staged choice entrance');
  await banner.getByTestId('cancel-staged-provider-switch').click();
  assert.equal(await bannerExit.count(), 0, 'Reduce Motion disables the staged choice exit');
  await toggle.click();
  assert.equal(await details.count(), 0);
  assert.deepEqual(await wrapper.evaluate(heights), []);
  assert.equal(await copy.count(), 0);
  assert.equal(await chat.getAttribute('data-native-polish-hydrating'), null);
  await page.evaluate(() => window.disposeMotion());
} finally {
  await browser.close();
}
