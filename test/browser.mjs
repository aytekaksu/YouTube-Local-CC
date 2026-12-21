// Run with Playwright installed. Uses a fresh test profile and a simulated YouTube
// player. All page requests stay inside this harness.
import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
const {chromium} = createRequire(import.meta.url)('playwright');
const extension=resolve(process.env.TEST_EXTENSION || 'extension');
const id='TestVideo01';
const other='TestVideo02';
const first='00:00:00,500 --> 00:00:02,000\nGüneş\n\n00:00:01,000 --> 00:00:03,000\nGökyüzü';
const url = key => 'https://www.youtube.com/watch?v='+key;
const fixture = `<!doctype html><html lang="en"><body>
<div id="movie_player"><div class="ytp-settings-menu"><div class="ytp-panel">
<div class="ytp-panel-menu"></div></div></div></div>
<script>
const p=document.querySelector('#movie_player');
let current, response, selected, runs=0, paused=true;
function move(id) {
  history.replaceState({},'', '/watch?v='+id);
  current=id;selected={};
  response={videoDetails:{videoId:id}, playabilityStatus:{status:'OK'}};
  if(id==='TestVideo01')response.captions={playerCaptionsTracklistRenderer:{
    captionTracks:[{vssId:'.en',languageCode:'en'}],
    audioTracks:[{captionTrackIndices:[0]},{captionTrackIndices:[0]}]}};
  window.dispatchEvent(new Event('yt-navigate-finish'));
}
move(new URL(location.href).searchParams.get('v'));
const tracks=()=>response.captions?.playerCaptionsTracklistRenderer.captionTracks||[];
Object.assign(p,{
  getPlayerResponse:()=>response,
  getVideoData:()=>({video_id:current,cpn:String(runs)}),
  getPlayerState:()=>paused?2:1, pauseVideo(){paused=true},
  getWatchNextResponse:()=>({currentVideoEndpoint:{watchEndpoint:{videoId:current}}}),
  getCurrentTime:()=>123.45, getPlaybackRate:()=>1.5, getVolume:()=>42, isMuted:()=>false,
  getOption:(_,key)=>key==='tracklist'?tracks().map(t=>({vss_id:t.vssId})):selected,
  setOption:(_,key,value)=>{if(key==='track')selected=value},
  loadVideoByPlayerVars(v){response=v.raw_player_response;window.applied=v;paused=false;runs++}
});
window.fixture={move,tracks,get selected(){return selected},get paused(){return paused},get runs(){return runs}};
</script></body></html>`;
async function start(dir) {
  const ctx=await chromium.launchPersistentContext(dir,{
    channel:'chromium',headless:true,
    executablePath:process.env.CHROMIUM,
    args:['--disable-extensions-except='+extension,'--load-extension='+extension,'--disable-background-networking']
  });
  await ctx.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.hostname==='www.youtube.com' && u.pathname==='/watch')
      return route.fulfill({contentType:'text/html',body:fixture});
    if (u.protocol==='chrome-extension:') return route.continue();
    return route.abort();
  });
  let sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:15000});
  const lib=await ctx.newPage();
  await lib.goto(new URL(sw.url()).origin.replace(/^null$/,sw.url().split('/worker.js')[0])+'/library.html');
  await lib.waitForFunction(()=>document.querySelector('#empty').textContent.length>0 || document.querySelectorAll('li').length);
  return {ctx,lib};
}
async function load(page, data) {
  const chooser=page.waitForEvent('filechooser');
  await page.locator('.local-cc-upload').click();
  await (await chooser).setFiles({name:'demo.srt',mimeType:'text/plain',buffer:Buffer.from(data)});
}
async function hasTrack(p) {
  await p.waitForFunction(()=>window.fixture.tracks().some(t=>t.vssId==='.yt-local'),null,{timeout:8000});
}
async function selected(p) {
  await p.waitForFunction(()=>window.fixture.selected.vss_id==='.yt-local',null,{timeout:8000});
}
async function body(p) {
  return p.evaluate(async()=> {
    const track=window.fixture.tracks().find(t=>t.vssId==='.yt-local');
    return (await (await fetch(track.baseUrl)).json()).events;
  });
}
test('upload, native tracks, replacement, navigation, restart, backup and removal',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'local-cc-test-'));
  let {ctx,lib}=await start(dir);
  t.after(async()=>{await ctx.close();await rm(dir,{recursive:true,force:true})});
  assert.equal(await lib.locator('li').count(),0);
  const p=await ctx.newPage();
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  await p.goto(url(id));
  await load(p,first);
  await selected(p);
  assert.deepEqual((await body(p)).map(c=>[c.tStartMs,c.dDurationMs,c.segs[0].utf8]),
    [[500,500,'Güneş'],[1000,1000,'Güneş\nGökyüzü'],[2000,1000,'Gökyüzü']]);
  assert.deepEqual(await p.evaluate(()=>[
    window.fixture.paused, window.applied.start, window.fixture.tracks()[0].vssId,
    window.applied.raw_watch_next_response.currentVideoEndpoint.watchEndpoint.videoId,
    window.applied.raw_player_response.captions.playerCaptionsTracklistRenderer.audioTracks.map(a=>a.captionTrackIndices)
  ]),[true,123.45,'.en',id,[[0,1],[0,1]]]);
  await load(p,'invalid');
  await p.waitForFunction(()=>document.querySelector('.local-cc-upload').textContent.includes('Invalid'));
  assert.equal((await body(p))[0].segs[0].utf8,'Güneş');
  await load(p,'WEBVTT\n\n00:00.500 --> 00:02.000\nNew');
  await p.waitForFunction(async()=> (await (await fetch(window.fixture.tracks()[1].baseUrl)).json()).events[0].segs[0].utf8==='New');
  assert.equal(await p.evaluate(()=>window.fixture.runs),1);
  await p.evaluate(other=>window.fixture.move(other),other);
  await p.waitForFunction(()=>document.querySelector('.local-cc-upload').textContent.includes('Choose file'));
  assert.equal(await p.evaluate(()=>window.fixture.tracks().length),0);
  await load(p,first);
  await selected(p);
  assert.equal((await body(p)).length,3);
  await p.evaluate(id=>window.fixture.move(id),id);
  await selected(p);
  assert.equal((await body(p))[0].segs[0].utf8,'New');
  await p.reload();
  await selected(p);
  assert.equal((await body(p)).length,1);
  await lib.waitForFunction(()=>document.querySelectorAll('li').length===2);
  assert.deepEqual(errors,[]);
  await lib.locator('#auto').uncheck();
  await lib.waitForFunction(async()=> (await chrome.storage.local.get('auto')).auto===false);
  await ctx.close();
  ({ctx,lib}=await start(dir));
  const reopened=await ctx.newPage();
  await reopened.goto(url(id));
  await hasTrack(reopened);
  assert.equal(await reopened.evaluate(()=>window.fixture.selected.vss_id),undefined);
  assert.equal((await body(reopened))[0].segs[0].utf8,'New');
  const download=lib.waitForEvent('download');
  await lib.locator('#backup').click();
  const backup=join(dir,'copy.json');
  await (await download).saveAs(backup);
  lib.on('dialog', d=>d.accept());
  await lib.locator('.remove').first().click();
  await lib.waitForFunction(()=>document.querySelectorAll('li').length===1);
  await lib.locator('#json').setInputFiles(backup);
  await lib.waitForFunction(()=>document.querySelectorAll('li').length===2);
});
