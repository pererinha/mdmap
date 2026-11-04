// Level limit: typed in the map's gear, 1 draws the centre and its branches only; set from the settings, 2 draws every
// node of Canal, 0 every node again, each change on the map already open, and the gear shows the value; a branch on the last level has no fold button; search finds a drawn
// node and nothing for a node past the limit; renaming a drawn node changes only its line of the note; Tab on a node on
// the last level adds the child to the note, draws nothing new and leaves the map's keys working; Copy as Mermaid
// copies the whole note. The limit and the note are put back.
const { connect, sleep, reloadPlugin, openEditor, clickNode, clickAt, md, shot, view, CANAL } = require('./lib');

const FILE = 'Levels-e2e.md';

const titles = page => page.evaluate(`(${view})().editor.instance.getNodes().map(n => n.data.title)`);
const setLimit = async (page, limit) => {
  await page.evaluate(limit => app.plugins.plugins.mdmap.settingsActions.setLevelLimit(limit), limit);
  await sleep(600);
};
const hasFold = (page, title) => page.evaluate(title => {
  const node = Array.from(document.querySelectorAll('.react-flow__node')).find(n => n.querySelector('.mdmap-title')?.textContent === title);
  return node ? !!node.querySelector('.mdmap-fold') : null;
}, title);
/** Opens the map's gear, types the number in its "Level limit" field and closes the gear; returns the setting. */
async function gearLimit(page, value) {
  await page.evaluate(`(${view})().contentEl.querySelector('.mdmap-settings-button').click()`);
  await sleep(300);
  await page.click('.mdmap-level-limit');
  await page.keyboard.down('Meta'); await page.keyboard.press('a', { commands: ['SelectAll'] }); await page.keyboard.up('Meta');
  await page.keyboard.type(String(value));
  await sleep(600);
  await page.evaluate(`(${view})().contentEl.querySelector('.mdmap-settings-button').click()`);
  await sleep(300);
  return page.evaluate(() => app.plugins.plugins.mdmap.settings.levelLimit);
}
/** The value the gear's "Level limit" field shows. */
async function gearValue(page) {
  await page.evaluate(`(${view})().contentEl.querySelector('.mdmap-settings-button').click()`);
  await sleep(300);
  const value = await page.evaluate(() => document.querySelector('.mdmap-level-limit')?.value ?? null);
  await page.evaluate(`(${view})().contentEl.querySelector('.mdmap-settings-button').click()`);
  await sleep(300);
  return value;
}
/** Types the text in the search field and returns how many matches it counts; the field is cleared after. */
async function searchCount(page, text) {
  await page.click('.mdmap-search-input');
  await page.keyboard.type(text, { delay: 20 });
  await sleep(300);
  const count = await page.evaluate(() => document.querySelector('.mdmap-search-count')?.textContent ?? null);
  await page.keyboard.press('Escape');
  await sleep(200);
  return count === null ? null : Number(count.split('/')[1]);
}

(async () => {
  const ctx = await connect();
  const { page } = ctx;
  const initial = await page.evaluate(() => app.plugins.plugins.mdmap.settings.levelLimit);
  await page.evaluate(async ({ file, content }) => {
    const existing = app.vault.getAbstractFileByPath(file);
    if (existing) await app.vault.modify(existing, content); else await app.vault.create(file, content);
    // Saved, because reloading the plugin reads the settings from its data again.
    app.plugins.plugins.mdmap.settings.levelLimit = 0;
    await app.plugins.plugins.mdmap.saveSettings();
  }, { file: FILE, content: CANAL });
  try {
    await reloadPlugin(page);
    await openEditor(page, FILE);
    await sleep(800);
    ctx.drain();
    const all = await titles(page);
    console.log('limit 0:', JSON.stringify(all), '| every node:', all.length === 7, '| Pesquisa has a fold button:', await hasFold(page, 'Pesquisa'));

    // 1. limit 1 typed in the gear of the open map: the centre and its branches; the branches lose their fold buttons
    const typed = await gearLimit(page, 1);
    const one = await titles(page);
    console.log('limit 1 typed in the gear: saved', typed, '|', JSON.stringify(one), '| centre and branches only:', one.length === 3 && ['Pesquisa', 'Roteiro'].every(t => one.includes(t)),
      '| Pesquisa has no fold button:', (await hasFold(page, 'Pesquisa')) === false);
    console.log(await shot(page, 'levels-01-limit-1'));

    // 2. limit 2: one level more, which is all of Canal; 0 again: every node
    await setLimit(page, 2);
    const two = await titles(page);
    console.log('limit 2 from the settings: the gear shows', JSON.stringify(await gearValue(page)), '| matches:', (await gearValue(page)) === '2');
    await setLimit(page, 0);
    const zero = await titles(page);
    console.log('limit 2:', two.length, 'nodes | limit 0 again:', zero.length, 'nodes | both draw every node:', two.length === 7 && zero.length === 7);

    // 3. search at limit 1: a drawn node is found, a node past the limit is not
    await setLimit(page, 1);
    const found = await searchCount(page, 'Roteiro');
    const hidden = await searchCount(page, 'Introdução');
    console.log('search at limit 1: "Roteiro"', found, '| "Introdução"', hidden, '| finds only what is drawn:', found === 1 && hidden === 0);

    // 4. renaming a drawn node changes only its line; the hidden nodes stay in the note
    const r = await clickNode(page, 'Roteiro');
    await clickAt(page, r);
    await page.keyboard.down('Meta'); await page.keyboard.press('a', { commands: ['SelectAll'] }); await page.keyboard.up('Meta');
    await page.keyboard.type('Script', { delay: 20 });
    await page.keyboard.press('Escape');
    await sleep(800);
    const renamed = await md(page, FILE);
    console.log('rename at limit 1: only the line changed, hidden nodes kept:', renamed === CANAL.replace('## Roteiro', '## Script'));

    // 5. Tab on a branch on the last level: the child goes to the note, the map draws nothing new and no edit is open
    await clickNode(page, 'Pesquisa');
    await page.keyboard.press('Tab');
    await sleep(800);
    const withChild = await md(page, FILE);
    const added = withChild.split('\n').filter(line => !renamed.split('\n').includes(line));
    const after = await titles(page);
    const editing = await page.evaluate(() => !!document.querySelector('.mdmap-editable'));
    console.log('Tab on Pesquisa at limit 1: note gained', JSON.stringify(added), '| under Pesquisa:', withChild.indexOf(added[0]) > withChild.indexOf('### Artigos') && withChild.indexOf(added[0]) < withChild.indexOf('## Script'),
      '| map draws nothing new:', after.length === 3 && ['Pesquisa', 'Script'].every(t => after.includes(t)), '| no edit left open:', !editing);
    // the map's keys still work: undo takes the child back
    await page.keyboard.down('Meta'); await page.keyboard.press('z'); await page.keyboard.up('Meta');
    await sleep(800);
    console.log('Cmd+Z after it takes the child back:', (await md(page, FILE)) === renamed);

    // 6. Copy as Mermaid at limit 1 copies every node of the note
    await page.evaluate(async file => {
      const leaf = app.workspace.getLeavesOfType('markdown').find(l => l.view.file?.path === file) ?? app.workspace.getLeaf('split');
      if (leaf.view.file?.path !== file) await leaf.openFile(app.vault.getAbstractFileByPath(file));
      app.workspace.setActiveLeaf(leaf, { focus: true });
    }, FILE);
    await sleep(400);
    await page.evaluate(() => app.commands.executeCommandById('mdmap:copy-mermaid'));
    await sleep(500);
    const mermaid = await page.evaluate(() => require('electron').clipboard.readText());
    console.log('Copy as Mermaid at limit 1 has every node:', ['Canal', 'Pesquisa', 'Referências', 'Artigos', 'Script', 'Introdução', 'Desenvolvimento'].every(t => mermaid.includes(t)));
  } finally {
    await page.evaluate(async ({ file, initial }) => {
      app.workspace.getLeavesOfType('mdmap').filter(l => l.view.getState().file === file).forEach(l => l.detach());
      app.workspace.getLeavesOfType('markdown').filter(l => l.view.file?.path === file).forEach(l => l.detach());
      const note = app.vault.getAbstractFileByPath(file);
      if (note) await app.vault.delete(note);
      app.plugins.plugins.mdmap.settings.levelLimit = initial;
      await app.plugins.plugins.mdmap.saveSettings();
    }, { file: FILE, initial });
    console.log('limit put back:', JSON.stringify(await page.evaluate(() => app.plugins.plugins.mdmap.settings.levelLimit)), '| was', JSON.stringify(initial));
  }
  ctx.browser.disconnect();
})().catch(e => { console.error('ERR', e); process.exit(1); });
