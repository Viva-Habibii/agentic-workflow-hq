'use strict';
const http=require('node:http'),fs=require('node:fs'),fsa=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const fixture=String.raw`
window.module={exports:{}};
class Plugin{async loadData(){return null;}async saveData(d){this.saved=structuredClone(d);}registerView(type,f){this.factory=f;}addRibbonIcon(){}addCommand(){}}
class ItemView{constructor(leaf){this.contentEl=leaf.contentEl;}}
class TFile{constructor(path){this.path=path}}
class TFolder{constructor(path){this.path=path}}
window.process={platform:'win32'};
const vf={folder:new TFolder('Notes'),md:new TFile('Notes/fixture.md')};
window.__fixtureVault={adapter:{getBasePath:()=>'/fixture'},getAbstractFileByPath:p=>p==='Notes'?vf.folder:p==='Notes/fixture.md'?vf.md:null,
 read:async()=>window.__fixtureText||('normal line\\n'+'x'.repeat(8100))};
const stat=p=>({isSymbolicLink:()=>false,isFile:()=>p.endsWith('.md'),isDirectory:()=>!p.endsWith('.md'),size:8300,ino:42,dev:1,mtimeMs:3});
window.require=id=>id==='obsidian'?{Plugin,ItemView,TFile,TFolder,Notice:class{}}
  :id==='node:crypto'?{randomUUID:()=>crypto.randomUUID()}:id==='node:fs/promises'?{realpath:async p=>p,lstat:async p=>stat(p),stat:async p=>stat(p)}
  :id==='node:path'?{resolve:p=>p,join:(p,n)=>p+'/'+n}:(()=>{throw Error(id);})();
`;
const workflow=String.raw`
(async()=>{
  const status=document.querySelector('#test-status');
  const wait=(time=40)=>new Promise(r=>setTimeout(r,time));
  const check=(v,m)=>{if(!v)throw Error(m)};
  const until=async(f)=>{for(let i=0;i<16;i++){const value=f();if(value)return value;await wait(70);}};
  const click=async(label,within=document)=>{const b=[...within.querySelectorAll('button')].find(x=>x.textContent===label);
    check(b&&!b.disabled,'Missing enabled button: '+label);b.click();await wait()};
  try {
    const P=module.exports;const p=new P();const leaves=[{contentEl:document.querySelector('#host')}];
    p.app={workspace:{getLeavesOfType:()=>leaves},vault:window.__fixtureVault};await p.onload();
    const v=leaves[0].view=p.factory(leaves[0]);await v.onOpen();await wait(180);
    check(document.querySelector('.ahqo-office svg'), 'Office SVG did not mount');
    await click('Kanban');
    check(document.querySelectorAll('.ahqo-column').length===7,'Expected seven visible columns; archive hidden');
    await click('Show archived');
    check(document.querySelectorAll('.ahqo-column').length===8,'Archive column missing');
    await click('Team');document.querySelector('[aria-label="Team label"]').value='Fictional Reviewer';
    await click('Add label');await click('Kanban');
    await click('Create a card');document.querySelector('.ahqo-edit input[required]').value='Synthetic review';
    document.querySelector('.ahqo-edit select').selectedIndex=1;
    await click('Create card');
    check(p.saved.cards[0]?.assignee,'Assignee not persisted');
    await click('Agentic Brain',document.querySelector('nav'));await click('Enable Brain recording');
    await click('Kanban');await click('Synthetic review');
    const move=document.querySelector('[aria-label="Move card to"]');move.value='ready';
    await click('Move card');
    check(p.saved.cards[0].status==='ready','Wrong board move');
    document.querySelector('[aria-label="Completion evidence"]').value='Fictional local confirmation';
    document.querySelector('.ahqo-card-panel input[type=checkbox]').checked=true;
    await click('Close card as Done');
    check(p.saved.cards[0].status==='done'&&p.saved.records.length===1,'Closure/Brain record missing');
    await click('Agentic Brain',document.querySelector('nav'));check(document.querySelector('.ahqo-graph g'),'Graph evidence missing');
    const one=leaves[0].contentEl;
    one.querySelector('[aria-label="Selected note read folder"]').value='Notes';await click('Confirm read folder',one);
    one.querySelector('[aria-label="Selected note filename"]').value='fixture.md';await click('Read this note',one);
    check(one.querySelector('.ahqo-preview').textContent.includes('Partial copy: 8000 of '),'Missing owner-visible truncation');
    const confirmOld=one.querySelector('.ahqo-preview input[type=checkbox]');confirmOld.checked=true;
    const oldButton=[...one.querySelectorAll('button')].find(x=>x.textContent==='Import selected copy');
    const two=document.createElement('div');document.body.append(two);
    const leaf2={contentEl:two};leaves.push(leaf2);const v2=leaf2.view=p.factory(leaf2);v2.tab='brain';await v2.onOpen();
    await click('Revoke note folder',two);
    two.querySelector('[aria-label="Selected note read folder"]').value='Notes';await click('Confirm read folder',two);
    oldButton.click();await wait();
    check(p.saved.imports.length===0&&!one.querySelector('.ahqo-preview pre'),'Old preview revived across revoke/regrant');
    one.querySelector('[aria-label="Selected note filename"]').value='fixture.md';await click('Read this note',one);
    one.querySelector('.ahqo-preview input[type=checkbox]').checked=true;await click('Import selected copy',one);
    check(p.saved.imports.length===1&&p.saved.imports[0].truncated===true,'Confirmed partial copy did not save');
    await v2.onClose();leaves.pop();two.remove();
    await click('Screen privacy',document.querySelector('nav'));
    check(!document.querySelector('.ahqo-graph')&&document.querySelector('.ahqo nav button:nth-child(2)').disabled,'Privacy left Brain or board visible');
    await click('Exit screen privacy',document.querySelector('nav'));
    await click('Kanban');await click('Synthetic review');await click('Reopen card');
    check(p.saved.cards[0].status==='todo'&&p.saved.records.length===1,'Reopen manufactured a completion');
    await click('Office',document.querySelector('nav'));await wait(180);
    check(document.querySelector('.ahqo-office svg'),'Final office missing');
    const pong=await until(()=>document.querySelector('[aria-label="Play ping pong"]'));
    const pin=[...document.querySelectorAll('[aria-label]')].find(x=>/pinball/i.test(x.getAttribute('aria-label')));
    check(pong,'No table tennis entry: '+[...document.querySelectorAll('.ahqo-office [aria-label]')].map(x=>x.getAttribute('aria-label')).join('|')+' / '+document.querySelector('.ohq-err')?.textContent);
    check(pin,'No pinball entry');
    pong.dispatchEvent(new MouseEvent('click',{bubbles:true}));await wait(100);
    check(document.querySelector('[aria-label="Ping pong table"]'),'Ping pong game did not open');
    await click('Stop playing (Esc)');
    const arcade=document.querySelector('[aria-label="Play pinball"]');check(arcade,'Missing cabinet after game close');
    arcade.dispatchEvent(new MouseEvent('click',{bubbles:true}));await wait(100);
    check(document.querySelector('[aria-label="Orbital pinball playfield"]'),'Pinball game did not open');
    await click('Stop playing (Esc)');
    status.textContent='BROWSER_OK';
  }catch(e){status.textContent='BROWSER_FAIL '+e.stack;}
})();
`;
(async()=>{
  const chrome=process.env.AHQ_CHROME||['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p=>fs.existsSync(p));
  assert.ok(chrome,'No existing Chrome/Edge binary found.');
  const profile=await fsa.mkdtemp(path.join(os.tmpdir(),'ahqo-chrome-'));
  const urls=[];const server=http.createServer((req,res)=>{
    urls.push(req.url);res.setHeader('content-security-policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none';");
    if(req.url==='/') {res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body><div id="test-status">BROWSER_START</div><div id="host"></div><script src="/fixture.js"></script><script src="/main.js"></script><script src="/workflow.js"></script></body></html>');}
    else if(req.url==='/fixture.js'||req.url==='/workflow.js'){res.setHeader('content-type','text/javascript');res.end(req.url==='/fixture.js'?fixture:workflow);}
    else if(req.url==='/main.js'||req.url==='/styles.css'){res.setHeader('content-type',req.url==='/main.js'?'text/javascript':'text/css');res.end(fs.readFileSync(path.join(root,req.url.slice(1))));}
    else{res.writeHead(404);res.end();}
  });
  let child;
  try{
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const photo=process.argv.includes('--screenshot')?['--screenshot='+path.join(root,'evidence','fixture-office.png')]:[];
    const args=[...photo,'--headless=new','--disable-background-networking','--disable-extensions','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--disable-default-apps','--disable-gpu','--renderer-process-limit=1','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1','--user-data-dir='+profile,'--window-size=1440,1020','--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'];
    child=spawn(chrome,args,{windowsHide:true});
    const chunks=[];const timeout=setTimeout(()=>child.kill(),24000);
    child.stdout.on('data',x=>chunks.push(x));child.stderr.resume();
    const result=await new Promise((r,j)=>{child.on('error',j);child.on('close',r);});clearTimeout(timeout);
    const dom=Buffer.concat(chunks).toString(), state=dom.match(/<div id="test-status">([\s\S]*?)<\/div>/)?.[1];
    console.log('Chromium exit',result,'fixture',state,'local URLs',JSON.stringify(urls));
    assert.equal(result,0);assert.equal(state,'BROWSER_OK');
    assert.ok(urls.every(u=>['/','/fixture.js','/workflow.js','/main.js','/styles.css','/favicon.ico'].includes(u)));
  }finally{
    await new Promise(r=>server.close(r));
    await fsa.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
