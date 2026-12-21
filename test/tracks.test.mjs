import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../extension/tracks.js';
const {idOf,checked,batch,parse,fromFile} = globalThis.LocalCC;
const id = 'Demo_-00001';
const text = '\ufeff1\r\n00:00:00,170 --> 00:00:02,030\r\nİlk <i>satır</i>\r\nİkinci &amp; son';
test('exact ID or a supported link', () => {
  for (const url of [id,'youtu.be/'+id+'?t=2','https://youtube.com/watch?t=11&v='+id,
    'https://www.youtube.com/shorts/'+id,'https://m.youtube.com/live/'+id,
    'youtube.com/embed/'+id]) assert.equal(idOf(url),id);
  for (const url of [id+'A','foo','https://youtube.com.other.example/watch?v='+id,
    'https://example.com/'+id,'youtube.com/playlist?list='+id,'https://youtube.com/watch?v=../example'])
    assert.equal(idOf(url),'');
});
test('SRT keeps milliseconds, Turkish letters, and newlines', () => {
  assert.deepEqual(parse(text),[[170,2030,'İlk satır\nİkinci & son']]);
});
test('WebVTT, overlap, cue settings, and malformed ranges', () => {
  const vtt = 'WEBVTT\n\nNOTE data\n\n00:02.03 --> 00:05.001 align:start\nA --> B\n\n00:00.010 --> 00:03.250\n123\n\n00:04.100 --> 00:02.100\nNo';
  assert.deepEqual(parse(vtt),[[10,3250,'123'],[2030,5001,'A --> B']]);
});
test('corrupt files cannot replace saved tracks',async () => {
  for (const bad of ['', '00:23:02,000 --> 00:23:00,999\nBad', 'X'.repeat(5000001)])
    assert.throws(()=>checked({id,text:bad}));
  await assert.rejects(fromFile(id,new File([new Uint8Array([0xfe,0x33])],'bad.srt')));
});
test('a backup is validated completely before writing',()=>{
  const record={id,text,name:'demo.srt'};
  assert.equal(batch([record])['cc.'+id].count,1);
  assert.throws(()=>batch([record,record]));
  assert.throws(()=>batch([record,{id:'x',text}]));
  assert.throws(()=>batch({}));
});
test('release source contains no user data or public extension resources',()=>{
  assert.deepEqual(JSON.parse(fs.readFileSync('extension/library.json')),[]);
  const m=JSON.parse(fs.readFileSync('extension/manifest.json'));
  assert.equal(m.web_accessible_resources,undefined);
  assert.deepEqual(m.permissions,['storage','unlimitedStorage']);
  for(const entry of m.content_scripts) assert.deepEqual(entry.matches,['https://www.youtube.com/*']);
});
