// Local CC, MIT. Cue parsing adapted from FaQxD233's YouTube Local Subtitles 2.0.2.
'use strict';
globalThis.LocalCC = (() => {
  const valid = id => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id);
  function idOf(value) {
    const input = String(value).trim();
    if (valid(input)) return input;
    try {
      const url = new URL(input.includes('://') ? input : 'https://' + input);
      if (!['https:', 'http:'].includes(url.protocol)) return '';
      const [, path, part] = url.pathname.split('/');
      let id = '';
      if (url.hostname === 'youtu.be') id = path;
      if (['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
        if (path === 'watch') id = url.searchParams.get('v');
        if (['embed', 'shorts', 'live'].includes(path)) id = part;
      }
      return valid(id) ? id : '';
    } catch { return ''; }
  }

  function clock(str) {
    const m = /^(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)(?:[,.](\d{1,3}))?$/.exec(str);
    if (!m) return NaN;
    return ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000
      + Number((m[4] || '').padEnd(3, '0'));
  }
  const entities = {amp:'&',lt:'<',gt:'>',nbsp:' ',quot:'"',apos:"'",lrm:'\u200e',rlm:'\u200f'};
  function clean(line) {
    return line.replace(/\{\\[^}]*\}/g, '').replace(/\\N/g, '\n')
      .replace(/<br\s*\/?>/gi,'\n')
      .replace(/<\/?(?:b|i|u|s|c|v|font|lang|ruby|rt|rp|span|em|strong)(?=[\s.>/])[^>]*>/gi,'')
      .replace(/<\d+(?::\d+)+(?:\.\d+)?>/g,'')
      .replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos|nbsp|lrm|rlm));/gi,
        (raw, dec, hex, name) => {
          if (name) return entities[name.toLowerCase()];
          const n = parseInt(dec || hex, dec ? 10 : 16);
          return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : raw;
        });
  }
  function parse(text) {
    const cues = [];
    let cue, comment = false;
    const flush = () => {
      if (cue?.lines.length && cue.b > cue.a) cues.push([cue.a, cue.b, cue.lines.join('\n')]);
      cue = null;
    };
    for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.trim();
      if (!line) { flush(); comment = false; continue; }
      if (!cue && /^(NOTE(?:\s|$)|STYLE$|REGION$)/.test(line)) comment = true;
      if (comment) continue;
      const m = /^([\d.,:]+)\s*-->\s*([\d.,:]+)(?:\s|$)/.exec(line);
      if (m) {
        if (cue && /^\d+$/.test(cue.lines.at(-1))) cue.lines.pop();
        flush();
        cue = {a:clock(m[1]), b:clock(m[2]), lines:[]};
      } else if (cue) {
        const s = clean(line).trim();
        if (s) cue.lines.push(s);
      }
    }
    flush();
    return cues.sort((a,b) => a[0]-b[0]);
  }
  function checked(row) {
    if (!valid(row?.id) || typeof row.text !== 'string' || row.text.length > 5000000)
      throw Error('Invalid video ID or subtitle file (5 MB maximum).');
    const count = parse(row.text).length;
    if (!count) throw Error('No valid SRT or WebVTT cues.');
    return {id:row.id, name:String(row.name || row.id).slice(0,200), text:row.text, count};
  }
  async function fromFile(id, file) {
    if (file.size > 5000000) throw Error('5 MB maximum per track.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const enc = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    return checked({id,name:file.name,text:new TextDecoder(enc,{fatal:true}).decode(bytes)});
  }
  const key = id => 'cc.' + id;
  function batch(tracks) {
    if (!Array.isArray(tracks)) throw Error('Invalid backup.');
    const map = {};
    for (const track of tracks) {
      const item = checked(track);
      if (map[key(item.id)]) throw Error('Duplicate video ID in backup.');
      map[key(item.id)] = item;
    }
    return map;
  }
  return {valid,idOf,parse,key,checked,fromFile,batch};
})();
