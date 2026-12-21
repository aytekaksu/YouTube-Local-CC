// Runs in Chromium's isolated world. The page cannot call the storage API.
(() => {
  'use strict';
  const {idOf, key, parse, fromFile} = LocalCC;
  const db = chrome.storage.local;
  const en = {upload:'Upload local subtitles', idle:'Choose file', loading:'Loading…', ready:'cues',
    ad:'Waiting for ad', unsupported:'Unavailable', failed:'Retry', invalid:'Invalid file', saved:'Saved', storage:'Storage error'};
  const tr = {upload:'Yerel altyazı yükle', idle:'Dosya seç', loading:'Yükleniyor…', ready:'altyazı',
    ad:'Reklam bekleniyor', unsupported:'Desteklenmiyor', failed:'Tekrar dene', invalid:'Geçersiz dosya',
    saved:'Kaydedildi', storage:'Kaydedilemedi'};
  const lang = () => /^tr/i.test(document.documentElement?.lang || navigator.language) ? tr : en;
  const current = () => location.pathname === '/watch' ? idOf(location.href) : '';
  let id, revision = 0, count = 0, status = 'idle', note = '', timer;
  let menu, item, label, content, observer;
  const ready = chrome.runtime.sendMessage('ready').catch(() => false);

  function render() {
    if (!content) return;
    const l = lang();
    const text = note || (status === 'ready' ? count + ' ' + l.ready : l[status]);
    if (label.textContent !== l.upload) label.textContent = l.upload;
    if (content.textContent !== text) content.textContent = text;
    item.hidden = !id;
  }
  function notice(code) {
    note = lang()[code];
    clearTimeout(timer);
    timer = setTimeout(() => { note = ''; render(); }, 4200);
    render();
  }
  function send(cues, select) {
    document.dispatchEvent(new CustomEvent('lcc:video', {detail:JSON.stringify({id,cues,select})}));
  }
  async function refresh(force = false, select = false) {
    const next = current();
    if (!force && next === id) return;
    const token = ++revision;
    const hadTrack = count > 0;
    id = next;
    status = 'idle';
    note = '';
    count = 0;
    render();
    if (!id) { if (hadTrack) send([], false); return; }
    try {
      await ready;
      const k = key(next);
      const data = await db.get([k, 'auto']);
      if (revision !== token || current() !== next) return;
      const row = data[k];
      if (!row) {
        if (hadTrack) send([], false);
        return;
      }
      const cues = parse(row.text);
      count = cues.length;
      status = 'saved';
      render();
      send(cues, select || data.auto !== false);
    } catch { if (token === revision) notice('storage'); }
  }

  function choose(event) {
    if (!event.isTrusted || !id || current() !== id) return;
    event.preventDefault();
    event.stopPropagation();
    const target = id;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.srt,.vtt';
    picker.onchange = async () => {
      const file = picker.files?.[0];
      if (!file || current() !== target) return;
      let track;
      try { track = await fromFile(target, file); }
      catch { notice('invalid'); return; }
      if (current() !== target) return;
      try {
        await db.set({[key(target)]:track});
        if (current() === target) refresh(true, true);
      } catch { notice('storage'); }
    };
    picker.click();
  }

  function attach() {
    if (!menu || !id) return;
    const panel = [...menu.querySelectorAll('.ytp-panel-menu')].find(el => {
      const parent = el.closest('.ytp-panel');
      return parent && !parent.querySelector('.ytp-panel-header');
    });
    if (!panel || item?.parentNode === panel) return;
    item = document.createElement('div');
    item.className = 'ytp-menuitem local-cc-upload';
    item.setAttribute('role','menuitem');
    item.tabIndex = 0;
    const icon = document.createElement('div');
    icon.className = 'ytp-menuitem-icon';
    label = document.createElement('div');
    label.className = 'ytp-menuitem-label';
    content = document.createElement('div');
    content.className = 'ytp-menuitem-content';
    item.append(icon,label,content);
    item.addEventListener('click',choose);
    item.addEventListener('keydown',e => {
      if (e.key === 'Enter' || e.key === ' ') choose(e);
    });
    panel.append(item);
    render();
  }
  function check() {
    if (!chrome.runtime?.id) { observer?.disconnect(); clearInterval(poll); item?.remove(); return; }
    refresh();
    const target = document.querySelector('#movie_player .ytp-settings-menu');
    if (menu !== target) {
      observer?.disconnect();
      menu = target;
      if (menu) {
        observer = new MutationObserver(attach);
        observer.observe(menu,{childList:true,subtree:true});
      }
    }
    attach();
  }
  document.addEventListener('lcc:status',e => {
    if (typeof e.detail === 'string' && Object.hasOwn(en,e.detail)) {
      status = e.detail;
      render();
    }
  });
  chrome.storage.onChanged.addListener((delta, area) => {
    if (area === 'local' && id && delta[key(id)]) refresh(true);
  });
  window.addEventListener('yt-navigate-finish',check,true);
  window.addEventListener('pageshow',check);
  const poll = setInterval(check,900);
  check();
})();
