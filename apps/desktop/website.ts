export type SiteKind = 'tasks' | 'weather' | 'egypt';

export const eras = [
  ['Around 2600 BCE', 'The pyramids of Giza', 'Old Kingdom rulers built monumental tombs near the Nile. Look closely at the Giza complex and you find temples and smaller tombs alongside the great pyramids.'],
  ['30 BCE', 'Egypt under Rome', 'After Cleopatra VII died, Egypt became a Roman province. Grain grown along the Nile helped feed Rome.'],
  ['642 CE', 'A new capital on the Nile', 'Arab armies took control of Egypt from the Byzantine Empire. Fustat grew into a center of government and trade near what is now Cairo.'],
  ['969 CE', 'Cairo takes shape', 'The Fatimids founded a new city north of Fustat. They called it al-Qahira, the name we know today as Cairo.'],
  ['1869', 'The Suez Canal opens', 'The canal linked the Mediterranean and Red Seas. Ships could now travel between Europe and Asia without sailing around southern Africa.'],
  ['1953', 'Egypt becomes a republic', 'After the revolution of 1952, Egypt abolished the monarchy. The country became a republic the following year.'],
];

const egyptPage = `
<style>
body{background:#101e23;color:#ffefd1}main{background:#152c32;border-color:#b69562}
header{margin:24px 0;background:#efbf73;border-radius:16px;overflow:hidden}
svg{display:block;width:100%}summary{cursor:pointer;font-weight:600;padding:18px 0}
details{border-bottom:1px solid #587176}summary span,a{color:#ffce83}
summary span{display:inline-block;min-width:158px}details p{margin:0 0 24px;color:#e3ede9}
footer{line-height:2}
</style>
<header><svg viewBox="0 0 660 200" role="img" aria-label="Pyramids beside the Nile at sunset">
<circle cx="475" cy="72" r="50" fill="#ffebae"/>
<path fill="#be713e" d="M0 150L150 120 400 144 660 92V200H0"/>
<path fill="#e09b52" d="M190 160L340 40 486 160M44 160L178 68 312 160"/>
<path fill="#633c31" d="M340 40L486 160H379M178 68L312 160H210"/>
<path fill="#20505c" d="M0 151Q280 168 660 142V200H0"/>
<path stroke="#efbf73" stroke-width="3" d="M420 162h100m-84 10h66m-54 10h50"/>
</svg></header>
<p>Six moments along the Nile · Select a date to explore</p>
<button id="expand">Read all</button>
${eras.map(([date,title,story],i) => '<details '+(i===0?'open':'')+'><summary><span>'+date+'</span>'+title+'</summary><p>'+story+'</p></details>').join('')}
<footer>Further reading · <a href="https://www.arch.cam.ac.uk/files/timeline_of_egypt_resource_0.pdf">Cambridge timeline</a> · <a href="https://www.metmuseum.org/essays/egypt-in-the-old-kingdom-ca-2649-2150-b-c">The Met</a></footer>
<script>
const expand = document.querySelector('#expand');
const chapters = [...document.querySelectorAll('details')];
function update(){expand.textContent = chapters.every(c=>c.open) ? 'Close all' : 'Read all'}
chapters.forEach(c=>c.ontoggle=update);
expand.onclick=()=>{const open=!chapters.every(c=>c.open); chapters.forEach(c=>c.open=open); update()};
</script>`;

const taskPage = `
<p id="progress" role="status"></p>
<form id="entry">
  <input id="name" aria-label="Task name" placeholder="What needs doing?" required maxlength="160">
  <input id="due" aria-label="Due date" type="date">
  <button id="submit">Add task</button>
  <button type="button" id="cancel" hidden>Cancel</button>
</form>
<nav aria-label="Show tasks"><button>All</button><button>Open</button><button>Done</button></nav>
<ul></ul>
<button id="undo" hidden>Undo removal</button>
<footer id="storage">Tasks stay in this browser on this device.</footer>
<script>
const $ = s => document.querySelector(s);
const key = 'tasks:' + location.pathname;
const form = $('#entry'), field = $('#name'), due = $('#due');
let tasks = [], editing = null, removed = null, filter = 'All';
try {
  const list = JSON.parse(localStorage.getItem(key));
  if (Array.isArray(list)) tasks = list.filter(t => t && typeof t.name === 'string' && typeof t.due === 'string' && typeof t.done === 'boolean');
} catch { $('#storage').textContent = 'Storage unavailable. Changes may be temporary.'; }
function save() {
  try { localStorage.setItem(key, JSON.stringify(tasks)); }
  catch { $('#storage').textContent = 'Changes are temporary. Browser storage unavailable.'; }
  render();
}
function finish() {
  form.reset(); editing = null; $('#submit').textContent = 'Add task'; $('#cancel').hidden = true;
}
$('#cancel').onclick = finish;
form.onsubmit = e => {
  e.preventDefault();
  const name = field.value.trim();
  if (!name) return field.focus();
  if (editing) Object.assign(editing, {name, due:due.value});
  else { tasks.push({name, due:due.value, done:false}); if (filter === 'Done') filter = 'Open'; }
  finish(); save(); field.focus();
};
$('#undo').onclick = () => {
  if (!removed) return;
  tasks.splice(removed.index,0,removed.task); removed = null; filter = 'All'; save();
};
function render() {
  $('#progress').textContent = tasks.filter(t => t.done).length + ' of ' + tasks.length + ' completed';
  $('#undo').hidden = !removed;
  document.querySelectorAll('nav button').forEach(b => {
    b.setAttribute('aria-pressed', String(filter === b.textContent));
    b.onclick = () => { filter = b.textContent; render(); };
  });
  const list = $('ul'); list.replaceChildren();
  tasks.forEach((task,index) => {
    if (filter !== 'All' && task.done !== (filter === 'Done')) return;
    const row = document.createElement('li');
    const check = document.createElement('input'), label = document.createElement('label');
    check.type = 'checkbox'; check.checked = task.done;
    check.onchange = () => { task.done = check.checked; save(); };
    label.append(check, document.createTextNode(task.name)); row.append(label);
    if (task.due) {
      const time = document.createElement('time'); time.dateTime = task.due;
      time.textContent = new Date(task.due+'T12:00').toLocaleDateString(undefined,{dateStyle:'medium'}); row.append(time);
    }
    const edit = document.createElement('button'), remove = document.createElement('button');
    edit.textContent = 'Edit'; remove.textContent = 'Remove';
    edit.onclick = () => {
      if ((field.value || due.value) && !confirm('Replace your current draft?')) return;
      editing = task; field.value = task.name; due.value = task.due;
      $('#submit').textContent = 'Save task'; $('#cancel').hidden = false; field.focus();
    };
    remove.onclick = () => {
      if (editing === task) finish();
      removed = {task,index}; tasks.splice(index,1); save();
    };
    row.append(edit,remove); list.append(row);
  });
  if (!list.children.length) list.textContent = tasks.length ? 'No tasks in this view.' : 'Add your first task above.';
}
render();
</script>`;

const weatherPage = `
<p>Dubai, UAE · Sample forecast</p>
<nav aria-label="Temperature unit"><button>°C</button><button>°F</button></nav>
<section aria-live="polite"><strong></strong><h2></h2><p id="details"></p></section>
<button id="next">Next sample</button>
<footer>Offline example with sample readings. No live weather feed.</footer>
<script>
const samples = [['Sunny','10 AM',30,42,12],['Dusty','2 PM',35,31,28],['Evening haze','7 PM',28,65,8]];
let index = 0, fahrenheit = false;
function render() {
  const [sky,time,c,h,w] = samples[index];
  document.querySelector('strong').textContent = fahrenheit ? Math.round(c*1.8+32)+'°F' : c+'°C';
  document.querySelector('h2').textContent = sky + ' · ' + time;
  document.querySelector('#details').textContent = 'Humidity ' + h + '% · Wind ' + w + ' km/h';
  document.querySelectorAll('nav button').forEach((b,i) => {
    b.setAttribute('aria-pressed',String(Boolean(i) === fahrenheit));
    b.onclick = () => { fahrenheit = Boolean(i); render(); };
  });
}
document.querySelector('#next').onclick = () => { index = (index+1)%samples.length; render(); };
render();
</script>`;

/** User text only appears in escaped text nodes. Both templates work without a server. */
export function website(kind: SiteKind, heading: string, color: string): string {
  const title = heading.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const accent = /^#[a-f0-9]{6}$/i.test(color) ? color : '#2563eb';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${title}</title>
<style>
*{box-sizing:border-box}body{--accent:${accent};color-scheme:dark;margin:0;background:#090c12;color:#f6f8ff;font:16px/1.5 system-ui;accent-color:var(--accent)}
main{max-width:760px;margin:8vh auto;padding:clamp(18px,5vw,48px);background:linear-gradient(150deg,color-mix(in srgb,var(--accent) 19%,#10151e),#10151e 55%);border:1px solid #ffffff20;border-radius:24px;overflow-wrap:anywhere}
h1{font-size:clamp(28px,5vw,46px);line-height:1.13;letter-spacing:-.04em;margin:0}p,time,footer,ul{color:#bdc9dc}
button,input{font:inherit;border:1px solid #ffffff26;border-radius:10px;padding:10px 14px;background:#101722;color:white;min-width:0}
button{cursor:pointer}button:hover{border-color:white}button[aria-pressed=true],#submit,#next,#expand{background:var(--accent)}
form,nav,li{display:flex;align-items:center;flex-wrap:wrap;gap:8px}nav{margin:24px 0}#name,label{flex:1 1 180px}
ul{padding:0}li{border-top:1px solid #ffffff20;padding:14px 0}label{cursor:pointer;color:white}label:has(:checked){text-decoration:line-through;color:#99a6ba}
input[type=checkbox]{width:18px;height:18px;margin-right:12px;vertical-align:middle}footer,time,li button{font-size:14px}footer{margin-top:32px}
strong{font-size:clamp(64px,11vw,104px);letter-spacing:-.06em;line-height:1}h2{margin-bottom:0}
@media(max-width:760px){main{margin:12px}#name,label{flex-basis:100%}}
</style></head><body><main><h1>${title}</h1>
${kind === 'egypt' ? egyptPage : kind === 'tasks' ? taskPage : weatherPage}
</main></body></html>`;
}
