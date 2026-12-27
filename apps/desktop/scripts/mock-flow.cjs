const { app, ipcMain } = require('electron');

// Inject failures only in this isolated Electron test process.
const attempts = [];
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => {
  if (channel !== 'mentor:send') return handle(channel, listener);
  return handle(channel, async (event, input) => {
    if (input.text.startsWith('Timeout')) {
      attempts.push(input.text);
      if (attempts.length === 1 || attempts.length === 3) {
        await new Promise(resolve => setTimeout(resolve, 200));
        throw Error('IPC timeout');
      }
    }
    return listener(event, input);
  });
};
const { once } = require('node:events');
app.setPath('userData', process.env.FUSE_TEST_PROFILE);

async function exercise() {
  const wait = async (find, name) => {
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      const found = find();
      if (found) return found;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw Error('Timed out waiting for ' + name);
  };
  const button = label => wait(() => [...document.querySelectorAll('button')]
    .find(b => b.textContent.trim() === label && !b.disabled), label);
  if (!localStorage.getItem('fuse-local-session')) {
    (await button('Sign in locally')).click();
    await wait(() => document.querySelector('#idea'), 'idea');
    return;
  }
  const idea = await wait(() => document.querySelector('#idea'), 'restored session');
  await wait(() => document.body.innerText.includes('Demo'), 'demo workspace');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(idea, 'A task list');
  idea.dispatchEvent(new Event('input', { bubbles: true }));
  idea.form.requestSubmit();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    await wait(() => document.querySelector('.chat-reveal'), 'animated reply');
  (await button('My team')).click();
  await button('Suggest a default');
  if (!document.body.innerText.includes('My team')) throw Error('Missing sent suggestion');
  for (const [label, expected] of [
    ['Show me an example', 'For example, someone taps'],
    ['Suggest a default', 'I’d start with'],
    ['What are my options?', 'You can choose'],
  ]) {
    (await button(label)).click();
    await wait(() => document.querySelector('article:last-of-type')?.innerText.includes(expected), label);
  }
  (await button('Add a task')).click();
  await wait(() => document.body.innerText.includes('What should people be able to do with a task?'), 'next planning question');
  if (document.body.innerText.split('How should people start their list?').length !== 2)
    throw Error('Repeated first-action question');
  console.log('PASS example, default, options and next planning question');
  const composer = document.querySelector('#mentor-reply');
  const type = value => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(composer, value);
    composer.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const original = '  Timeout one\nsecond line  ';
  type(original);
  composer.blur();
  composer.form.requestSubmit();
  composer.form.requestSubmit();
  const retry = await button('Retry');
  if (!retry.getClientRects().length || !document.body.innerText.includes('IPC timeout'))
    throw Error('Missing visible timeout or Retry');
  if (composer.value !== original || document.activeElement !== composer)
    throw Error('Draft or focus lost after timeout');
  retry.click();
  await button('Their last open item');
  type('Timeout two');
  composer.form.requestSubmit();
  await wait(() => composer.value === '', 'pending send');
  type('New draft');
  (await button('Retry')).click();
  await wait(() => !document.querySelector('[role=alert]'), 'retry accepted');
  if (composer.value !== 'New draft') throw Error('Retry changed the next draft');
  composer.focus();
  composer.setSelectionRange(composer.value.length, composer.value.length);
  document.title = 'Ready for newline';
  await wait(() => composer.value === 'New draft\n', 'Shift+Enter newline');
  if (document.activeElement !== composer) throw Error('Shift+Enter lost focus');
  document.querySelector('[aria-label="New mission"]').click();
  const weather = await wait(() => document.querySelector('#idea'), 'weather idea');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(weather, 'Weather in Dubai');
  weather.dispatchEvent(new Event('input', { bubbles: true }));
  await button('Continue');
  weather.form.requestSubmit();
  for (const label of ['Just me','See hourly forecast','Wind and humidity','Always Dubai','Large numbers',
    'On a phone','Sample data for now','On this device only','Last forecast with its time',
    'Opening the forecast','Lock Spec & Hand off to Fuse Agent']) {
    (await button(label)).click();
  }
  await wait(() => document.querySelector('[aria-label="Permission to build"]'), 'demo permissions');
  for (const box of document.querySelectorAll('input[type=checkbox]')) if (!box.checked) box.click();
  (await button('Allow and continue')).click();
  const preview = () => document.querySelector('[aria-label="Dubai weather preview"]');
  if (preview()) throw Error('Preview before build');
  (await button('Start build')).click();
  await button('Run checks');
  await wait(() => document.body.innerText.includes('Demo build complete'), 'simulated build result');
  const check = (...parts) => wait(() => parts.every(part => preview()?.innerText.includes(part)), parts.join(' '));
  await check('Sunny', '30°C', '42%', '12 km/h');
  for (const [label, sky, temp] of [
    ['°F', 'Sunny', '86°F'], ['Next sample', 'Dusty', '95°F'],
    ['Next sample', 'Evening haze', '82°F'], ['Next sample', 'Sunny', '86°F'],
    ['°C', 'Sunny', '30°C'],
  ]) {
    (await button(label)).click();
    await check(sky, temp);
  }
  console.log('PASS Dubai weather planning, handoff, simulated build and interactive preview');
  document.querySelector('[aria-label="New mission"]').click();
  const todo = await wait(() => document.querySelector('#idea'), 'todo idea');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(todo, 'My todo app');
  todo.dispatchEvent(new Event('input', { bubbles: true }));
  await button('Continue');
  todo.form.requestSubmit();
  for (const label of ['Just me','What are my options?','Add a task','Set a due date','Their last open item','Simple and clean',
    'On a phone','No other services','Only the person who saved it','Save a draft','Creating an item',
    'Lock Spec & Hand off to Fuse Agent']) (await button(label)).click();
  await wait(() => document.querySelector('[aria-label="Permission to build"]') ||
    [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Start build'), 'task permissions');
  if (document.querySelector('[aria-label="Permission to build"]')) {
    for (const box of document.querySelectorAll('input[type=checkbox]')) if (!box.checked) box.click();
    (await button('Allow and continue')).click();
  }
  (await button('Start build')).click();
  const card = await wait(() => document.querySelector('[aria-label="Task list preview"]'), 'task card');
  if (preview() || !card.querySelector('button').disabled) throw Error('Wrong initial preview');
  const due = card.querySelector('input[type=date]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(due, '2027-01-02');
  due.dispatchEvent(new Event('input', { bubbles: true }));
  const field = card.querySelector('input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '  Read  ');
  field.dispatchEvent(new Event('input', { bubbles: true }));
  (await button('Add task')).click();
  const box = await wait(() => card.querySelector('input[type=checkbox]'), 'new task');
  if (card.querySelector('time')?.dateTime !== '2027-01-02' || due.value) throw Error('Due date or input reset');
  const filter = label => [...card.querySelectorAll('[aria-pressed]')].find(b => b.textContent === label).click();
  filter('Open');
  await wait(() => card.querySelector('[aria-pressed=true]').textContent === 'Open', 'open filter');
  box.click();
  await wait(() => card.innerText.includes('1 of 1 done') && card.innerText.includes('No open tasks.'), 'completion');
  filter('Done');
  (await wait(() => card.querySelector('input[type=checkbox]:checked'), 'done filter')).click();
  await wait(() => card.innerText.includes('No completed tasks yet.'), 'undo in done filter');
  filter('All');
  await wait(() => card.querySelector('time')?.dateTime === '2027-01-02', 'restored due date');
  await wait(() => card.innerText.includes('0 of 1 done'), 'undo');
  card.querySelector('[aria-label="Remove Read"]').click();
  await wait(() => card.innerText.includes('0 of 0 done'), 'removal');
  (await button('Sign out')).click();
  await button('Sign in locally');
  if (localStorage.getItem('fuse-local-session')) throw Error('Session survived sign-out');
}

app.once('browser-window-created', async (_, window) => {
  const page = window.webContents;
  try {
    await once(page, 'did-finish-load');
    const run = () => page.executeJavaScript('(' + exercise.toString() + ')()');
    await run();
    const loaded = once(page, 'did-finish-load');
    page.reload();
    await loaded;
    const newline = once(page, 'page-title-updated');
    const flow = run();
    await Promise.race([flow, newline]);
    for (const type of ['keyDown', 'char', 'keyUp']) {
      page.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : 'Enter', modifiers: ['shift'] });
    }
    await flow;
    require('node:assert/strict').deepEqual(attempts, [
      'Timeout one\nsecond line', 'Timeout one\nsecond line', 'Timeout two', 'Timeout two',
    ]);
    console.log('PASS timeout, single submission, exact draft, Shift+Enter, focus, visible Retry and independent next draft');
    require('node:fs').writeFileSync(require('node:path').join(process.env.FUSE_TEST_PROFILE, 'passed'), '');
    console.log('PASS local sign-in, reload, chat, quick reply, fallback and sign-out');
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
require('../out/main/index.js');
