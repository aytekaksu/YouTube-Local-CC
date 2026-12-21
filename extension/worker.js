'use strict';
importScripts('tracks.js');
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// One-time provisioning for private builds. A public install always starts empty.
let initializing;
async function provision() {
  const db = chrome.storage.local;
  if ((await db.get('initialized')).initialized) return;
  const response = await fetch(chrome.runtime.getURL('library.json'));
  if (!response.ok) throw Error('Library missing');
  const records = LocalCC.batch(await response.json());
  const existing = await db.get(Object.keys(records));
  for (const k in existing) delete records[k];
  await db.set({...records, initialized:true});
}
function ready() {
  return initializing ??= provision().catch(err => { initializing = undefined; throw err; });
}
chrome.runtime.onInstalled.addListener(() => ready().catch(console.error));
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message !== 'ready') return;
  ready().then(() => respond(true), () => respond(false));
  return true;
});
