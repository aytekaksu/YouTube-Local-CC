'use strict';
const $ = id => document.getElementById(id);
const db = chrome.storage.local;
const {idOf, key, batch, fromFile} = LocalCC;
const tr = (chrome.i18n.getUILanguage() || navigator.language).startsWith('tr');
const copy = {
  title:'Altyazı kütüphanesi', about:'Dosyayı buradan veya YouTube ayarlarından seçebilirsin. Kayıtlar bu cihazda saklanır.',
  id:'YouTube bağlantısı veya video kimliği', file:'SRT veya WebVTT', save:'Kaydet',
  videos:'Videolar', export:'Yedek al', import:'Yedek yükle',
  auto:'Videoyu açtığımda kayıtlı altyazıyı seç',
  foot:'Her videoya bir dosya eklenebilir. Kaldırmadan önce yedek al. Bir altyazıyı silince açık video sekmesini yenile.'
};
if (tr) {
  document.documentElement.lang = 'tr';
  for (const el of document.querySelectorAll('[data-i]')) el.textContent = copy[el.dataset.i];
  $('search').placeholder = 'Dosya veya kimlik ara';
  $('search').setAttribute('aria-label', $('search').placeholder);
}
let list = [];
function message(text, error = false) {
  $('msg').classList.toggle('error',error);
  $('msg').textContent = text;
}
function handle(task) {
  return async event => {
    try { await task(event); }
    catch (e) { message(e.message || 'Error',true); }
  };
}
function save(name, value, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([value], {type}));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),30000);
}
function button(label, fn) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = handle(fn);
  return b;
}
function render() {
  const term = $('search').value.toLowerCase().trim();
  const shown = list.filter(row => (row.name+' '+row.id).toLowerCase().includes(term));
  $('num').textContent = term ? shown.length+' / '+list.length : String(list.length);
  $('backup').disabled = !list.length;
  $('rows').replaceChildren();
  $('empty').textContent = shown.length ? '' : term ? (tr?'Sonuç yok.':'No matches.')
    : (tr?'İlk videon için bir altyazı seç.':'Choose your first subtitle file above.');
  for (const row of shown) {
    const li = document.createElement('li');
    const div = document.createElement('div');
    const a = document.createElement('a');
    a.textContent = row.name;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.href = 'https://www.youtube.com/watch?v='+row.id;
    const sub = document.createElement('small');
    sub.textContent = row.id+'  ·  '+row.count+(tr?' altyazı':' cues');
    div.append(a,sub);
    const replace = button(tr?'Değiştir':'Replace',() => {
      $('url').value = row.id;
      $('file').value = '';
      $('file').focus();
      $('file').click();
    });
    const download = button(tr?'İndir':'Save file',() => {
      const ext = /^WEBVTT/i.test(row.text.trimStart()) ? '.vtt' : '.srt';
      save(row.id+ext,row.text,'text/plain;charset=utf-8');
    });
    const remove = button(tr?'Sil':'Remove',async () => {
      if (!confirm((tr?'Bu cihazdan silinsin mi? ':'Remove from this device? ')+row.name)) return;
      await db.remove(key(row.id));
      message(tr?'Altyazı silindi.':'Track removed.');
    });
    remove.className='remove';
    li.append(div,replace,download,remove);
    $('rows').append(li);
  }
}
async function load() {
  const data = await db.get(null);
  list = Object.entries(data).filter(([k,v])=> k.startsWith('cc.') && k===key(v.id))
    .map(([,row])=>row).sort((a,b)=>a.name.localeCompare(b.name));
  $('auto').checked = data.auto !== false;
  render();
}
$('search').oninput = render;
$('auto').onchange = handle(() => db.set({auto:$('auto').checked}));
$('pair').onsubmit = handle(async e => {
  e.preventDefault();
  const id = idOf($('url').value);
  if (!id) throw Error(tr?'Geçerli bir video adresi veya kimliği gir.':'Enter a valid YouTube link or video ID.');
  const row = await fromFile(id,$('file').files[0]);
  if (list.some(v=>v.id===id) && !confirm((tr?'Altyazı değiştirilsin mi? ':'Replace track for ')+id+'?')) return;
  await db.set({[key(id)]:row});
  $('pair').reset();
  $('search').value='';
  await load();
  message((tr?'Kaydedildi · ':'Saved · ')+id);
});
$('backup').onclick = () => save('local-cc-backup.json',JSON.stringify(list),'application/json');
$('restore').onclick = () => $('json').click();
$('json').onchange = handle(async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const data = batch(JSON.parse(await file.text()));
  const count = Object.keys(data).length;
  const conflicts = list.filter(x=>data[key(x.id)]).length;
  if (!confirm(tr ? count+' kayıt eklenecek. Değişecek kayıt sayısı '+conflicts+'. Devam edilsin mi?'
      : 'Import '+count+' tracks, replacing '+conflicts+' existing matches?')) return;
  await db.set(data);
  $('search').value='';
  await load();
  message(tr?'Yedek yüklendi.':'Import complete.');
});
chrome.storage.onChanged.addListener(handle(load));
handle(async () => {
  if (!await chrome.runtime.sendMessage('ready')) throw Error('Could not initialize library.');
  await load();
})();
