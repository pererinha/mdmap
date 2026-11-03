// Trackpad navigation: two-finger scrolling moves the map as far as the fingers move, like a web page, without
// zooming; pinching (a wheel event with ctrlKey on macOS) zooms around the fingers; the window's own zoom stays put.
// With "Scroll to zoom" turned on in the gear, the wheel zooms around the pointer instead, a pinch still zooms and
// dragging the empty canvas still moves the map; turned off again, the wheel moves the map as before.
const { connect, sleep, reloadPlugin, openEditor, md, shot, view, CANAL } = require('./lib');

const FILE = 'Trackpad-e2e.md';

async function viewport(page) {
  return page.evaluate(`(${view})().editor.instance.getViewport()`);
}

/** The canvas point under the given screen point. */
async function canvasAt(page, point) {
  return page.evaluate(`(${view})().editor.instance.screenToFlowPosition(${JSON.stringify(point)})`);
}

/** A gesture is a run of small wheel events, as a trackpad sends them. */
async function gesture(page, deltaX, deltaY, steps) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel({ deltaX: deltaX / steps, deltaY: deltaY / steps });
    await sleep(16);
  }
  await sleep(300);
}

/** Clicks the gear's switch with this label and closes the gear; returns the setting after the click. */
async function gearToggle(page, label) {
  // The panel renders after the click that opens it, so the row is waited for.
  return page.evaluate(`(async () => {
    const v = (${view})();
    const button = v.contentEl.querySelector('.mdmap-settings-button');
    button.click();
    const find = () => Array.from(v.contentEl.querySelectorAll('.mdmap-setting')).find(r => r.textContent.trim() === ${JSON.stringify(label)});
    for (let i = 0; i < 40 && !find(); i++) await new Promise(r => setTimeout(r, 50));
    const row = find();
    if (!row) return 'no row';
    row.querySelector('input').click();
    await new Promise(r => setTimeout(r, 100));
    button.click();
    return app.plugins.plugins.mdmap.settings.scrollToZoom;
  })()`);
}

const round = v => ({ x: Math.round(v.x * 10) / 10, y: Math.round(v.y * 10) / 10, zoom: Math.round(v.zoom * 1000) / 1000 });

(async () => {
  const ctx = await connect();
  const { page } = ctx;
  const initial = await page.evaluate(() => app.plugins.plugins.mdmap.settings.scrollToZoom);
  await page.evaluate(() => (app.plugins.plugins.mdmap.settings.scrollToZoom = false));
  await page.evaluate(async ({ file, content }) => {
    const existing = app.vault.getAbstractFileByPath(file);
    if (existing) await app.vault.modify(existing, content); else await app.vault.create(file, content);
  }, { file: FILE, content: CANAL });
  await reloadPlugin(page);
  await openEditor(page, FILE);
  ctx.drain();

  // A point on empty canvas, below the nodes.
  const point = await page.evaluate(() => {
    const r = document.querySelector('.react-flow__pane').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height * 0.85 };
  });
  await page.mouse.move(point.x, point.y);
  const windowZoom = () => page.evaluate(() => require('electron').webFrame.getZoomFactor());
  const windowZoom0 = await windowZoom();

  // 1. two fingers right and down: the map moves 120 px left and 200 px up, zoom unchanged
  const v0 = await viewport(page);
  await gesture(page, 120, 200, 10);
  const v1 = await viewport(page);
  const panned = { dx: Math.round((v1.x - v0.x) * 10) / 10, dy: Math.round((v1.y - v0.y) * 10) / 10 };
  console.log('two-finger scroll:', JSON.stringify(round(v0)), '->', JSON.stringify(round(v1)), '| moved', JSON.stringify(panned),
    '| one to one:', panned.dx === -120 && panned.dy === -200, '| zoom unchanged:', v1.zoom === v0.zoom);
  console.log(await shot(page, 'trackpad-01-scroll'));

  // 2. pinch out (zoom in) and in (zoom out); the canvas point under the fingers stays under them
  const under0 = await canvasAt(page, point);
  await page.keyboard.down('Control');
  await gesture(page, 0, -40, 8);
  await page.keyboard.up('Control');
  const v2 = await viewport(page);
  const under2 = await canvasAt(page, point);
  console.log('pinch out:', JSON.stringify(round(v1)), '->', JSON.stringify(round(v2)), '| zoomed in:', v2.zoom > v1.zoom,
    '| point under the fingers kept:', Math.abs(under2.x - under0.x) < 1 && Math.abs(under2.y - under0.y) < 1);
  console.log(await shot(page, 'trackpad-02-pinch-out'));

  await page.keyboard.down('Control');
  await gesture(page, 0, 80, 8);
  await page.keyboard.up('Control');
  const v3 = await viewport(page);
  const under3 = await canvasAt(page, point);
  console.log('pinch in:', JSON.stringify(round(v2)), '->', JSON.stringify(round(v3)), '| zoomed out:', v3.zoom < v2.zoom,
    '| point under the fingers kept:', Math.abs(under3.x - under0.x) < 1 && Math.abs(under3.y - under0.y) < 1);

  // 4. "Scroll to zoom" on in the gear: the wheel zooms around the pointer, in and out, on the map already open
  const on = await gearToggle(page, 'Scroll to zoom');
  console.log('the gear turns "Scroll to zoom" on:', JSON.stringify(on), on === true);
  await page.mouse.move(point.x, point.y);
  const under4 = await canvasAt(page, point);
  await gesture(page, 0, -120, 10);
  const v4 = await viewport(page);
  const under5 = await canvasAt(page, point);
  console.log('wheel up:', JSON.stringify(round(v3)), '->', JSON.stringify(round(v4)), '| zoomed in:', v4.zoom > v3.zoom,
    '| point under the pointer kept:', Math.abs(under5.x - under4.x) < 1 && Math.abs(under5.y - under4.y) < 1);
  console.log(await shot(page, 'trackpad-03-wheel-zoom'));
  await gesture(page, 0, 120, 10);
  const v5 = await viewport(page);
  const under6 = await canvasAt(page, point);
  console.log('wheel down:', JSON.stringify(round(v4)), '->', JSON.stringify(round(v5)), '| zoomed out:', v5.zoom < v4.zoom,
    '| point under the pointer kept:', Math.abs(under6.x - under4.x) < 1 && Math.abs(under6.y - under4.y) < 1);

  // a pinch still zooms
  await page.keyboard.down('Control');
  await gesture(page, 0, -40, 8);
  await page.keyboard.up('Control');
  const v6 = await viewport(page);
  console.log('on: pinch out:', JSON.stringify(round(v5)), '->', JSON.stringify(round(v6)), '| zoomed in:', v6.zoom > v5.zoom);
  await page.keyboard.down('Control');
  await gesture(page, 0, 40, 8);
  await page.keyboard.up('Control');

  // dragging the empty canvas still moves the map, as far as the mouse moves
  const v7 = await viewport(page);
  const onPane = await page.evaluate(p => !document.elementFromPoint(p.x, p.y).closest('.react-flow__node') && !!document.elementFromPoint(p.x, p.y).closest('.react-flow__pane'), point);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(point.x + 10 * i, point.y - 5 * i);
    await sleep(16);
  }
  await page.mouse.up();
  await sleep(300);
  const v8 = await viewport(page);
  const dragged = { dx: Math.round((v8.x - v7.x) * 10) / 10, dy: Math.round((v8.y - v7.y) * 10) / 10 };
  console.log('on: drag the empty canvas:', JSON.stringify(round(v7)), '->', JSON.stringify(round(v8)), '| started on the pane:', onPane,
    '| moved', JSON.stringify(dragged), '| as far as the mouse:', dragged.dx === 100 && dragged.dy === -50, '| zoom unchanged:', v8.zoom === v7.zoom);

  // 5. off again in the gear: the wheel moves the map one to one, without zooming
  const off = await gearToggle(page, 'Scroll to zoom');
  console.log('the gear turns "Scroll to zoom" off:', JSON.stringify(off), off === false);
  await page.mouse.move(point.x, point.y);
  const v9 = await viewport(page);
  await gesture(page, 120, 200, 10);
  const v10 = await viewport(page);
  const back = { dx: Math.round((v10.x - v9.x) * 10) / 10, dy: Math.round((v10.y - v9.y) * 10) / 10 };
  console.log('off: two-finger scroll:', JSON.stringify(round(v9)), '->', JSON.stringify(round(v10)), '| moved', JSON.stringify(back),
    '| one to one:', back.dx === -120 && back.dy === -200, '| zoom unchanged:', v10.zoom === v9.zoom);

  // 3. the Obsidian window did not zoom and the note was not written
  console.log('window zoom unchanged:', (await windowZoom()) === windowZoom0, '|', `${FILE} unchanged:`, (await md(page, FILE)) === CANAL,
    '| writes:', ctx.drain().filter(l => l.includes('wrote')).length);

  await page.evaluate(async value => {
    app.plugins.plugins.mdmap.settings.scrollToZoom = value;
    await app.plugins.plugins.mdmap.saveSettings();
  }, initial);
  await page.evaluate(async file => {
    app.workspace.getLeavesOfType('mdmap').filter(l => l.view.getState().file === file).forEach(l => l.detach());
    await app.vault.delete(app.vault.getAbstractFileByPath(file));
  }, FILE);
  ctx.browser.disconnect();
})().catch(e => { console.error('ERR', e); process.exit(1); });
