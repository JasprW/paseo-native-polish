import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { compileBrowserModule } from './browser-module-loader.mjs';

const adapter = await compileBrowserModule(new URL('../client/web.ts', import.meta.url));
const preferences = await compileBrowserModule(new URL('../client/preferences.ts', import.meta.url));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {}),
});

try {
  const page = await browser.newPage();
  await page.setContent(`
    <div id="surface" style="height:500px;display:flex;flex-direction:column">
      <div id="chat-region" style="flex:1;position:relative;overflow:hidden">
        <div data-testid="agent-chat-scroll"></div>
        <div style="position:absolute;bottom:0;left:0">
          <div data-testid="composer-track-scroll" style="height:28px;display:flex">
            <button data-testid="composer-diff-stat-pill">+3 −1</button><button>Tasks</button>
          </div>
        </div>
      </div>
      <div data-chat-rail-lane="true">
        <div id="composer">
          <div data-testid="message-input-root"><textarea></textarea></div>
        </div>
      </div>
    </div>
    <div id="other-surface" style="height:100px">
      <div data-testid="agent-chat-scroll"></div>
      <div data-testid="composer-track-scroll" style="height:28px"><button>Other pane</button></div>
      <div data-testid="message-input-root"></div>
    </div>
    <div id="other"><ul role="list"><li role="listitem">Other list</li></ul></div>
  `);
  await page.addScriptTag({ type: 'module', content: `
    import { installMotion } from '${adapter}';
    import { defaults, setPreferences } from '${preferences}';
    setPreferences({ ...defaults, edgePeek: false, elasticScroll: false });
    window.disposeMotion = installMotion();
    window.setPreferences = setPreferences;
    window.defaults = defaults;
  ` });
  await page.waitForFunction(() => typeof window.disposeMotion === 'function');
  const composer = page.locator('#composer');
  const row = page.locator('#queue-track [role="listitem"]');
  const exits = page.locator('body > [data-native-polish-ghost]');
  const pills = page.locator('#surface [data-testid="composer-track-scroll"]');
  const otherPills = page.locator('#other-surface [data-testid="composer-track-scroll"]');
  const createQueue = () => composer.evaluate(async el => {
    const track = document.createElement('div');
    track.id = 'queue-track';
    track.innerHTML = `<div><div style="overflow:auto;max-height:240px"><div>
      <ul role="list" aria-label="Queued messages"><li role="listitem" style="height:40px">
        First queued message<button>Cancel</button><button>Send</button>
      </li></ul></div></div></div>`;
    track.querySelector('button').addEventListener('click', () => track.remove());
    el.prepend(track);
    await Promise.resolve();
    const animation = track.querySelector('[role="listitem"]').getAnimations()[0];
    animation?.pause();
    return animation?.effect.getKeyframes().map(frame => Number.parseFloat(frame.translate.split(' ')[1] ?? '0')) ?? [];
  });

  assert.deepEqual(await createQueue(), [14, 0], 'the first queued message rises into place');
  const up = await pills.evaluate(el => el.getAnimations()[0]?.effect.getKeyframes().map(frame => Number.parseFloat(frame.translate.split(' ')[1] ?? '0')));
  assert.ok(up[0] > 30 && up[1] === 0, 'the pill rail slides up from its previous position');
  assert.equal(await page.locator('#chat-region').evaluate(el => getComputedStyle(el).overflowY), 'visible',
    'the moving pills remain visible beyond the resized chat');
  assert.equal(await otherPills.evaluate(el => el.getAnimations().length), 0, 'other panes stay still');
  assert.equal(await page.getByTestId('composer-diff-stat-pill').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Tasks' }).count(), 1);
  await pills.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.equal(await page.locator('#chat-region').evaluate(el => getComputedStyle(el).overflowY), 'hidden',
    'the host clip returns after the motion');
  await row.evaluate(async el => {
    const animation = el.getAnimations()[0];
    animation.finish();
    await animation.finished;
  });
  const initialRow = row.first();
  const list = page.locator('#queue-track [role="list"]');
  await list.evaluate(async el => {
    const second = document.createElement('li');
    second.setAttribute('role', 'listitem');
    second.style.height = '40px';
    second.innerHTML = 'Second queued message<button>Cancel</button><button>Send</button>';
    el.append(second);
    document.querySelector('[data-testid="composer-diff-stat-pill"]').textContent = '+100 −25';
    await Promise.resolve();
  });
  assert.equal(await initialRow.evaluate(el => el.getAnimations().length), 0, 'existing queue items stay still');
  const second = row.nth(1);
  assert.deepEqual(await second.evaluate(el => el.getAnimations()[0].effect.getKeyframes().map(frame => Number.parseFloat(frame.translate.split(' ')[1] ?? '0'))), [14, 0]);
  assert.ok(await pills.evaluate(el => Number.parseFloat(el.getAnimations()[0].effect.getKeyframes()[0].translate.split(' ')[1]) > 30),
    'pill updates do not prevent the rail from making room');
  await second.evaluate(async el => {
    const animation = el.getAnimations()[0];
    animation.finish();
    await animation.finished;
    el.textContent = 'Updated queued message';
    await Promise.resolve();
  });
  await pills.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.equal(await second.evaluate(el => el.getAnimations().length), 0, 'editing a row does not replay its entrance');
  await page.locator('#other li').evaluate(el => el.remove());
  assert.equal(await exits.count(), 0, 'an unrelated list does not get queue motion');

  await page.locator('textarea').focus();
  await page.locator('textarea').press('Enter');
  await second.evaluate(el => el.remove());
  assert.equal(await exits.count(), 1, 'a removed queue row slides out');
  const down = await pills.evaluate(el => el.getAnimations()[0]?.effect.getKeyframes().map(frame => Number.parseFloat(frame.translate.split(' ')[1] ?? '0')));
  assert.ok(down[0] < -30 && down[1] === 0, 'the pill rail slides down when space becomes available');
  assert.equal(await exits.getAttribute('aria-hidden'), 'true');
  assert.equal(await exits.getAttribute('inert'), '');
  assert.equal(await exits.innerText(), 'Updated queued message');
  assert.deepEqual(await exits.evaluate(el => el.getAnimations()[0].effect.getKeyframes().map(frame => Number.parseFloat(frame.translate.split(' ')[1] ?? '0'))), [0, 14]);
  await exits.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.equal(await exits.count(), 0);

  await initialRow.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await row.count(), 0);
  assert.equal(await exits.count(), 1, 'removing the final queue track slides its row out');
  await exits.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.equal(await exits.count(), 0);
  await pills.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));

  await composer.evaluate(async el => {
    const banner = document.createElement('div');
    banner.dataset.testid = 'staged-provider-switch-banner';
    banner.style.height = '40px';
    banner.textContent = 'Switching provider';
    el.prepend(banner);
    await Promise.resolve();
  });
  assert.ok(await pills.evaluate(el => Number.parseFloat(el.getAnimations()[0].effect.getKeyframes()[0].translate.split(' ')[1]) > 30),
    'the rail rises for a staged provider switch');
  await pills.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await composer.getByTestId('staged-provider-switch-banner').evaluate(el => el.remove());
  assert.ok(await pills.evaluate(el => Number.parseFloat(el.getAnimations()[0].effect.getKeyframes()[0].translate.split(' ')[1]) < -30),
    'the rail returns when the switch banner disappears');
  await pills.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));

  await createQueue();
  await pills.evaluate(el => {
    const animation = el.getAnimations()[0];
    animation.pause();
    animation.currentTime = 80;
  });
  const movingPosition = await pills.evaluate(el => el.getBoundingClientRect().top);
  await page.locator('#queue-track').evaluate(async el => { el.remove(); await Promise.resolve(); });
  const reversedPosition = await pills.evaluate(el => el.getBoundingClientRect().top);
  assert.ok(Math.abs(movingPosition - reversedPosition) < 1, 'a rapid reversal continues from the visible position');
  await pills.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.equal(await page.locator('#chat-region').evaluate(el => getComputedStyle(el).overflowY), 'hidden',
    'a reversed transition restores the host clip');
  await exits.evaluateAll(els => Promise.all(els.flatMap(el => el.getAnimations().map(animation => animation.finished))));

  await page.evaluate(() => window.setPreferences({ ...window.defaults, messages: false }));
  assert.deepEqual(await createQueue(), [], 'New messages disables queue entrances');
  assert.equal(await pills.evaluate(el => el.getAnimations().length), 0, 'New messages disables pill movement');
  await row.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await exits.count(), 0, 'New messages disables queue exits');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => window.setPreferences(window.defaults));
  assert.deepEqual(await createQueue(), [], 'Reduce Motion disables queue entrances');
  assert.equal(await pills.evaluate(el => el.getAnimations().length), 0, 'Reduce Motion disables pill movement');
  await row.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await exits.count(), 0, 'Reduce Motion disables queue exits');

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(async () => {
    document.hasFocus = () => false;
    window.dispatchEvent(new Event('blur'));
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  assert.deepEqual(await createQueue(), [14, 0], 'queue motion continues in a visible unfocused window');
  await row.evaluate(async el => {
    const animation = el.getAnimations()[0];
    animation.finish();
    await animation.finished;
  });
  await row.getByRole('button', { name: 'Cancel' }).click();
  await exits.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.deepEqual(await createQueue(), [], 'hidden queue changes remain still');
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await row.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await exits.count(), 1, 'a restored queue can animate after visibility returns');
  await exits.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await page.evaluate(() => window.disposeMotion());
} finally {
  await browser.close();
}
