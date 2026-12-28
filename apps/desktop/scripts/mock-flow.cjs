// Exercise the real IPC and parser without calling a provider.
process.env.FUSE_PROXY_URL = 'http://127.0.0.1';
let builds = 0;
globalThis.fetch = async (url, options) => {
  const request = JSON.parse(options.body);
  const prompt = request.messages[0].content;
  if (request.taskType === 'build' && prompt.includes('website editor')) {
    const {site,history,request:message} = JSON.parse(prompt.trim().split('\n').at(-1));
    if (site.title !== 'Stars & planets') throw Error('Wrong site');
    if (message === 'Any tips?') return Response.json({reply:JSON.stringify({answer:'Try a warmer palette.',changes:{}})});
    if (!history.length) throw Error('Missing conversation');
    return Response.json({reply:JSON.stringify({answer:'A new headline.',changes:{title:'A better title'}})});
  }
  if (request.taskType !== 'build' || !request.messages[0].content.includes('My todo app'))
    throw Error('Unexpected request');
  const item = {label:'Night',title:'Where to start?',body:'Find a dark spot.'};
  const site = {brand:'Night sky',title:'Stars & planets',intro:'Your first night out.',action:'Explore',
    palette:'ink',art:'orbit',sections:[{title:'Gear',layout:'cards',items:[item]},
      {title:'Questions',layout:'faq',items:[item]}]};
  builds++;
  if (builds === 3) return new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
  });
  return Response.json({reply: builds === 1 ? JSON.stringify(site) : 'broken'});
};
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
  const help = await wait(() => [...document.querySelectorAll('summary')].find(x => x.textContent === 'Why does this matter?'), 'why');
  help.click();
  (await button('Try My team')).click();
  const sample = document.querySelector('#mentor-reply');
  await wait(() => sample.value === 'My team', 'editable example');
  sample.form.requestSubmit();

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
  await wait(() => document.body.innerText.includes('What would help you manage a task?'), 'next planning question');
  if (document.body.innerText.split('How do you want to start your list?').length !== 2)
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
  (await button('Use my answer')).click();
  await button('Open tasks');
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
    'Opening the forecast']) {
    (await button(label)).click();
  }
  const plan = () => document.querySelector('[aria-label="Planning decisions"]');
  await wait(() => plan()?.innerText.includes('Checkpoint 11 of 11'), 'review');
  if (plan().querySelectorAll('button').length !== 10) throw Error('Incomplete summary');
  plan().querySelector('[aria-label="Edit decision 2.1"]').click();
  const edit = await wait(() => document.querySelector('[aria-label="Change answer"]'), 'inline edit');
  edit.value = 'Check current weather';
  (await button('Save change')).click();
  await wait(() => plan()?.innerText.includes('Check current weather') &&
    plan().innerText.includes('Opening the forecast'), 'revised plan');
  (await button('Approve plan and continue')).click();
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
  (await button('Download website')).click();
  console.log('PASS Dubai weather planning, handoff, simulated build and interactive preview');
  document.querySelector('[aria-label="New mission"]').click();
  const todo = await wait(() => document.querySelector('#idea'), 'todo idea');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(todo, 'My todo app');
  todo.dispatchEvent(new Event('input', { bubbles: true }));
  await button('Continue');
  todo.form.requestSubmit();
  for (const label of ['Just me','What are my options?','Add a task','Set a due date','Open tasks','Simple and clean',
    'On a phone','No other services','Only the person who saved it','Show saved tasks','Adding a task',
    'Approve plan and continue']) (await button(label)).click();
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
  const studio = card.closest('[aria-label="Preview studio"]');
  const control = label => studio.querySelector('[aria-label="' + label + '"]');
  (await button('Phone')).click();
  await wait(() => card.offsetWidth <= 375 && card.offsetWidth > 0, 'phone width');
  if (card.scrollWidth > card.clientWidth) throw Error('Phone preview overflow');
  (await button('Edit heading')).click();
  const heading = await wait(() => control('Preview heading'), 'heading input');
  heading.value = 'Weekend plans';
  (await button('Save heading')).click();
  await wait(() => card.querySelector('h3').textContent === 'Weekend plans', 'custom heading');
  control('Teal accent').click();
  await wait(() => control('Teal accent').ariaPressed === 'true', 'teal accent');
  const undo = () => control('Undo design change').click();
  undo();
  await wait(() => control('Cobalt accent').ariaPressed === 'true', 'undo accent');
  undo();
  await wait(() => card.querySelector('h3').textContent === 'My tasks', 'undo heading');
  control('Redo design change').click();
  await wait(() => card.querySelector('h3').textContent === 'Weekend plans', 'redo heading');
  control('Rose accent').click();
  await wait(() => control('Redo design change').disabled, 'new edit clears redo');
  (await button('Desktop')).click();
  await wait(() => studio.innerText.includes('full width'), 'desktop preview');
  if (!box.isConnected || card.querySelector('time')?.dateTime !== '2027-01-02') throw Error('Task reset');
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
  (await button('Undo removal')).click();
  (await wait(() => card.querySelector('[aria-label="Edit Read"]'), 'restored task')).click();
  await wait(() => field.value === 'Read', 'edit task');
  const change = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  change(field, 'Read chapter two');
  change(due, '2027-01-03');
  (await button('Save task')).click();
  await wait(() => card.querySelector('time')?.dateTime === '2027-01-03', 'edit date');
  (await button('Reset design')).click();
  await wait(() => card.querySelector('h3').textContent === 'My tasks', 'reset design');
  undo();
  await wait(() => card.querySelector('h3').textContent === 'Weekend plans', 'undo reset');
  const visit = async title => (await wait(() => [...document.querySelectorAll('button')].find(b =>
    b.title.startsWith(title)), title)).click();
  await visit('Weather in Dubai');
  await wait(() => preview() && !card.isConnected, 'switch to weather');
  if (preview().innerText.includes('Weekend plans')) throw Error('Preview data leaked');
  await visit('My todo app');
  await wait(() => {
    const reopened = document.querySelector('[aria-label="Task list preview"]');
    return reopened?.querySelector('h3').textContent === 'Weekend plans' &&
      reopened.querySelector('time')?.dateTime === '2027-01-03' && reopened.innerText.includes('Read chapter two');
  }, 'saved task and design');
  (await button('Download website')).click();
  (await button('Build offline')).click();
  const form = (await button('Add section')).form;
  const fields = [...form.querySelectorAll('input,textarea')];
  fields.forEach((el,i) => changeSite(el, 'Local text ' + i));
  function changeSite(el,value) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  (await button('Save and preview')).click();
  await wait(() => document.querySelector('iframe')?.srcdoc.includes('Local text 1'), 'offline custom site');
  (await button('Generate replacement')).click();
  await wait(() => document.querySelector('iframe')?.srcdoc.includes('Stars &amp; planets') ||
    document.querySelector('[role=alert]'), 'AI site');
  if (!document.querySelector('iframe')) throw Error(document.querySelector('[role=alert]').innerText);
  (await button('Generate replacement')).click();
  await wait(() => document.body.innerText.includes('incomplete'), 'invalid response');
  (await button('Generate replacement')).click();
  (await button('Stop generation')).click();
  await wait(() => document.body.innerText.includes('Generation stopped'), 'cancel website');
  const chat = async text => {
    changeSite(document.querySelector('[aria-label="Website chat"]'),text);
    (await button('Send request')).click();
  };
  const pageTitle = title => document.querySelector('iframe')?.srcdoc.includes('<title>'+title+'</title>');
  await chat('Any tips?');
  await wait(()=>document.body.innerText.includes('Try a warmer palette.'),'chat advice');
  await chat('Shorten the headline');
  await wait(()=>pageTitle('A better title'),'suggestion');
  (await button('Show original')).click();
  await wait(()=>pageTitle('Stars &amp; planets'),'compare');
  (await button('Show suggestion')).click();
  (await button('Apply changes')).click();
  await wait(()=>pageTitle('A better title'),'applied');
  (await button('Undo last change')).click();
  await wait(()=>pageTitle('Stars &amp; planets'),'undo');
  await chat('Shorten the headline');
  (await button('Discard')).click();
  await wait(()=>pageTitle('Stars &amp; planets'),'discard');
  (await button('Edit website')).click();
  const headline = (await button('Add section')).form.querySelectorAll('input')[1];
  changeSite(headline, 'Sky guide <script>');
  (await button('Save and preview')).click();
  await wait(() => document.querySelector('iframe')?.srcdoc.includes('Sky guide &lt;script&gt;'), 'safe edit');
  (await button('Download custom website')).click();
  (await button('Sign out')).click();
  await button('Sign in locally');
  if (localStorage.getItem('fuse-local-session')) throw Error('Session survived sign-out');
}

app.once('browser-window-created', async (_, window) => {
  const page = window.webContents;
  try {
    await once(page, 'did-finish-load');
    const assert = require('node:assert/strict');
    const downloads = new Map();
    page.session.on('will-download', (_, item) => {
      const name = item.getFilename();
      const path = require('node:path').join(process.env.FUSE_TEST_PROFILE, require('node:path').basename(name));
      item.setSavePath(path);
      downloads.set(name, new Promise(resolve => item.once('done', (_, state) => resolve({ state, path }))));
    });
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
    for (const name of ['dubai-weather.html', 'tasks.html', 'index.html']) {
      const file = await downloads.get(name);
      assert.equal(file?.state, 'completed', 'Download ' + name);
      const browser = new (require('electron').BrowserWindow)({
        show: false, width: 375, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
      });
      await browser.loadFile(file.path);
      const js = code => browser.webContents.executeJavaScript(code);
      assert.equal(await js('typeof window.fuse'), 'undefined');
      assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true);
      if (name === 'index.html') {
        assert.equal(await js('document.title'), 'Sky guide <script>');
        assert.equal(await js("document.querySelector('summary').click();document.querySelector('details').open"), true);
        assert.equal(await js("document.querySelectorAll('nav a').length"), 2);
      } else if (name === 'tasks.html') {
        assert.equal(await js('document.title'), 'Weekend plans');
        assert.equal(await js('document.querySelectorAll("li").length'), 0);
        await js(`document.querySelector('#name').value = 'Test offline';
          document.querySelector('#submit').click();
          document.querySelector('input[type=checkbox]').click();`);
        await browser.loadFile(file.path);
        assert.equal(await js('document.querySelector("input[type=checkbox]").checked'), true);
        await js(`document.querySelector('li button:last-child').click(); document.querySelector('#undo').click()`);
        assert.equal(await js('document.querySelector("label").textContent'), 'Test offline');
      } else {
        assert.equal(await js(`document.querySelector('nav button:last-child').click();
          document.querySelector('#next').click(); document.querySelector('strong').textContent`), '95°F');
      }
      browser.destroy();
      console.log('PASS standalone ' + name);
    }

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
