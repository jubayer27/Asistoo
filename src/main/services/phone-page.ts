/** The whole page for the phone. Text from the app is only ever set as text. */
export const PHONE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Asistoo"><meta name="theme-color" content="#0b6258"><title>Asistoo</title>
<style nonce="NONCE">
:root{color-scheme:light dark;--bg:#f6f6f3;--card:#fff;--ink:#1c211f;--soft:#5d6763;--line:#dfe2dd;--main:#0b6258;--late:#b3261e}
@media (prefers-color-scheme:dark){:root{--bg:#141716;--card:#1e2321;--ink:#eceeea;--soft:#a3ada8;--line:#333a37;--main:#5cc3b1;--late:#ff9d94}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.45 system-ui,sans-serif;padding:max(20px,env(safe-area-inset-top)) 16px 40px;max-width:560px;margin-inline:auto}
h1{font-size:26px;margin:4px 0 16px}h2{font-size:15px;color:var(--soft);margin:26px 0 8px;font-weight:600}
form{display:grid;gap:10px}textarea,input{font:inherit;width:100%;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:inherit}
textarea{resize:none;min-height:52px}.row{display:flex;gap:10px}button{font:inherit;font-weight:600;border:1px solid var(--line);background:var(--card);color:inherit;border-radius:12px;padding:12px 16px;min-height:48px}
.main{background:var(--main);border-color:var(--main);color:#fff;flex:1}@media (prefers-color-scheme:dark){.main{color:#08211d}}
ul{list-style:none;margin:0;padding:0;background:var(--card);border:1px solid var(--line);border-radius:14px}li{display:flex;gap:12px;align-items:center;padding:4px 14px;min-height:52px}li+li{border-top:1px solid var(--line)}
label{display:flex;gap:12px;align-items:center;flex:1;padding:8px 0}input[type=checkbox]{width:24px;height:24px;flex:none;accent-color:var(--main)}small{display:block;color:var(--soft);font-size:14px}.late{color:var(--late)}
p{color:var(--soft)}#say{min-height:1.4em;margin:10px 0 0}[hidden]{display:none!important}
</style></head><body>
<main id="join" hidden><h1>Connect this phone</h1><p>It then shows your tasks and meetings of today, and you can add new ones. Only do this with your own phone.</p><form id="pair"><input id="name" maxlength="40" aria-label="Name of this phone" value="My phone"><button class="main">Connect</button></form></main>
<main id="home" hidden><h1 id="day"></h1><form id="add"><textarea id="text" rows="2" maxlength="2000" aria-label="New task or note" placeholder="Call Rahim tomorrow 4pm"></textarea><div class="row"><button class="main" value="task">Add task</button><button value="note">Save as note</button></div></form><div id="lists"></div></main>
<p id="say" role="status"></p>
<script nonce="NONCE">
const $=(i)=>document.getElementById(i),say=(t)=>{$('say').textContent=t||''}
const go=async(p,b)=>{const r=await fetch(p,b?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}:{});const j=await r.json();if(!r.ok)throw Object.assign(new Error(j.error),{code:r.status});return j}
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x)e.textContent=x;return e}
const show=(d)=>{$('join').hidden=true;$('home').hidden=false;$('day').textContent=new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})
const out=[];const list=(name,l,row)=>{if(!l.length)return;out.push(el('h2','',name));const u=el('ul');l.forEach(x=>u.append(row(x)));out.push(u)}
const task=(t)=>{const li=el('li'),la=el('label'),c=el('input'),s=el('span','',t.title);c.type='checkbox';c.onchange=()=>go('/done',{id:t.id,done:c.checked}).then(d=>{show(d);say('Done: '+t.title)}).catch(e=>{c.checked=false;say(e.message)});if(t.when)s.append(el('small',t.late?'late':'',t.when));la.append(c,s);li.append(la);return li}
list('Meetings today',d.events,(e)=>{const li=el('li'),s=el('span','',e.title);s.append(el('small','',e.when));li.append(s);return li});list('Today',d.today,task);list('Next',d.next,task);list('Without a date',d.some,task)
if(!out.length)out.push(el('p','','Nothing is open. Add a task above.'));$('lists').replaceChildren(...out)}
const load=()=>go('/data').then(show).catch(e=>{if(e.code===401){$('home').hidden=true;if(code){$('join').hidden=false;say('')}else say(e.message)}else say(e.message==='Failed to fetch'||e.message==='Load failed'?'The computer does not answer. It has to be on, and in the same Wi-Fi.':e.message)})
let code=location.pathname==='/p'?location.hash.slice(1):'';if(code)history.replaceState(null,'','/')
$('pair').onsubmit=(e)=>{e.preventDefault();go('/pair',{code,name:$('name').value}).then(()=>{code='';load()}).catch(x=>say(x.message))}
$('add').onsubmit=(e)=>{e.preventDefault();const kind=e.submitter&&e.submitter.value||'task',text=$('text').value.trim();if(!text)return;go('/add',{text,kind}).then(d=>{$('text').value='';show(d);say(kind==='note'?'Note saved':'Task added')}).catch(x=>say(x.message))}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});load()
</script></body></html>`
