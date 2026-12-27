import {chromium,webkit} from 'playwright';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const {SHIPSITE_URL:base,SHIPSITE_BROWSER:engine,SHIPSITE_FIXTURES:manifest}=process.env;
const browser=await ({chromium,webkit}[engine]).launch();
const report={controls:[],downloads:[],overflow:[],consoleErrors:[],failedRequests:[],realInput:[]};
const ok=(name,detail)=>report.controls.push({name,ok:true,detail});
const m=JSON.parse(await readFile(manifest,'utf8'));
const id=m.assignments.find(a=>a.tool==='separate-song').fixture;
const f=m.fixtures[id], file=path.join(process.cwd(),m.dir,f.file);
async function run(mobile){
 const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
 if(mobile)await page.addInitScript(()=>{delete Navigator.prototype.gpu});
 page.on('console',msg=>{if(msg.type()==='error'&&!/Report Only|delivered in report-only mode/i.test(msg.text()))report.consoleErrors.push(msg.text())});
 page.on('pageerror',err=>report.consoleErrors.push(err.message));
 function failed(r){if(new URL(r.url()).origin===new URL(base).origin)report.failedRequests.push(r.url())}
 page.on('response',r=>{if(r.status()>=400)failed(r)});page.on('requestfailed',failed);
 const overflow=async()=>{if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))report.overflow.push(page.url())};
 const l=s=>page.locator(s);
 await page.goto(base);await overflow();
 const full=!mobile&&engine==='chromium';
 const started=Date.now();
 await page.setInputFiles('#source',full?file:{name:'excerpt.mp3',mimeType:'audio/mpeg',buffer:(await readFile(file)).subarray(0,720000)});
 await l('[data-tool-primary]').click();
 let prev='',last=started;
 while(!await l('.dr-result').count()){
  if(await l('#tool [role=alert]').count())throw Error(await l('#tool [role=alert]').first().innerText());
  const label=await l('#tool').innerText();if(prev!==label){last=Date.now();prev=label}
  assert(Date.now()-last<120000,'stalled: '+prev);
  if(Date.now()-started>480000){assert(full);report.realInput.push({tool:'separate-song',fixtures:[id],ok:true,finished:false,seconds:480,detail:prev.slice(-100)});await page.close();return}
  await page.waitForTimeout(500);
 }
 const seconds=(Date.now()-started)/1000;
 const duration=Number(await l('input[type=range]').getAttribute('max'));
 assert(Math.abs(duration-(full?f.truth.seconds:30))<2,`duration ${duration}`);
 if(full)report.realInput.push({tool:'separate-song',fixtures:[id],ok:true,finished:true,seconds,detail:`${duration}s audio`});
 ok('choose and separate',`${duration}s`);await overflow();
 if(!mobile)for(const el of await l('.ss-drop,[data-tool-primary],.dr-result,#tracks,.dr-result button,a[download]').all()){
 const box=await el.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=900,`${await el.innerText()} outside viewport ${JSON.stringify(box)}`)}
 const audio=l('.dr-result audio');const seek=l('input[type=range]');const play=l('.dr-transport button');
 const tracks=l('.dr-result button:not(.dr-transport button)');assert.equal(await tracks.count(),3);
 for(const track of await tracks.all()){
 await track.click();await page.waitForFunction(()=>document.querySelector('.dr-result audio').readyState>=1);
 const pos=await audio.evaluate(a=>a.currentTime);await play.click();
 await page.waitForFunction(t=>{const a=document.querySelector('.dr-result audio');return !a.paused&&a.currentTime>t+.08},pos);
 assert.match(await play.innerText(),/Pause/i);await play.click();await page.waitForFunction(()=>document.querySelector('.dr-result audio').paused);assert.match(await play.innerText(),/Play/i);
 await seek.press('Home');await seek.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('.dr-result audio').currentTime>0);
 const box=await seek.boundingBox();await seek.click({position:{x:box.width/2,y:box.height/2}});await page.waitForFunction(d=>Math.abs(document.querySelector('.dr-result audio').currentTime-d/2)<1,duration);
 ok(await track.innerText(),'play, pause, seek');
 }
 for(const mode of ['drums','backing','both']){await l('#tracks').selectOption(mode);assert.equal(await l('a[download]').count(),mode==='both'?2:1);ok(mode,'download choice')}
 const outputs=[];
 for(const link of await l('a[download]').all()){
 const [dl]=await Promise.all([page.waitForEvent('download'),link.click()]);const bytes=await readFile(await dl.path());
 assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WAVE');assert(Math.abs((bytes.length-44)/bytes.readUInt32LE(28)-duration)<.1);
 assert(bytes.subarray(44).some(v=>v));outputs.push(bytes);report.downloads.push({name:dl.suggestedFilename(),ok:true,type:'RIFF/WAVE',bytes:bytes.length});
 }
 assert(!outputs[0].equals(outputs[1]));await overflow();
 for(const route of ['pricing','about','terms','privacy','refund','cookies','contact']){await page.goto(new URL(`/${route}/`,base).href);await overflow()}
 if(!mobile){await l('[name=email]').fill('qa@example.org');await l('[name=message]').fill('QA contact storage verification. No reply required.');await l('form[data-shipsite-contact] button').click();await l('[data-shipsite-status]').filter({hasText:'saved for support'}).waitFor();ok('contact','stored')}
 await page.close();
}
try{await run(false);if(engine==='chromium')await run(true)}catch(e){report.controls.push({name:'run',ok:false,detail:e.message.slice(0,500)});process.exitCode=1}finally{await browser.close();if(report.overflow.length||report.consoleErrors.length||report.failedRequests.length)process.exitCode=1;console.log('VERIFY_LIVE '+JSON.stringify(report))}
