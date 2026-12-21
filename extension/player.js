// Native player integration derived from FaQxD233's YouTube Local Subtitles
// v2.0.2 (MIT, a35676e224851d8d26163f774b6a81bdd0ce8aad). See LICENSE.
// The page receives only the current track. It never has extension privileges.
(() => {
  'use strict';
  const TRACK_LANG = 'yt-local';
  const TRACK_VSS_ID = '.yt-local';
  const MARKER_PARAM = 'local_cc_track';
  const STICKY_LANGUAGE_KEY = 'yt-player-caption-sticky-language';
  const state = {videoId:'', cues:[], version:0, blobUrls:{}, captionActionAt:0};
  const POLL_MS = 150;
  const WAIT_LIMIT_MS = 180000;
  const AD_SETTLE_MS = 1300;
  let generation = 0;
  let requested = false;
  let playerSeen, activePlayback = '', busy = false, attempts = 0;
  let lastApply = 0;
  const t = () => /^tr/i.test(document.documentElement?.lang || navigator.language)
    ? 'Yerel altyazı' : 'Local subtitles';
  const toMs = value => value;
  function mergeOverlaps(cues) {
    const points = [...new Set(cues.flatMap((cue) => [cue.start, cue.end]))].sort((a, b) => a - b);
    const merged = [];
    let active = [];
    let next = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const from = points[i];
      const to = points[i + 1];
      active = active.filter((cue) => cue.end > from);
      while (next < cues.length && cues[next].start <= from) {
        if (active.length >= 128) throw Error('Too many overlapping cues');
        active.push(cues[next++]);
      }
      if (!active.length) continue;
      const text = [...new Set(active.map((cue) => cue.text))].join('\n');
      const last = merged[merged.length - 1];
      if (last && last.end === from && last.text === text) last.end = to;
      else merged.push({ start: from, end: to, text });
    }
    return merged;
  }

  function buildJson3(cues) {
    return JSON.stringify({
      wireMagic: 'pb3',
      pens: [],
      wsWinStyles: [],
      wpWinPositions: [],
      events: cues.map((cue) => ({
        tStartMs: toMs(cue.start),
        dDurationMs: Math.max(1, toMs(cue.end) - toMs(cue.start)),
        segs: [{ utf8: cue.text }],
      })),
    });
  }

  function buildSrv3(cues) {
    const escapeXml = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const body = cues.map((cue) => {
      const start = toMs(cue.start);
      return `<p t="${start}" d="${Math.max(1, toMs(cue.end) - start)}">${escapeXml(cue.text)}</p>`;
    }).join('');
    return `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>${body}</body></timedtext>`;
  }


  function resolveLocalUrl(rawUrl) {
    const text = String(rawUrl || '');
    if (!text.includes(MARKER_PARAM)) return '';

    let url;
    try {
      url = new URL(text, location.href);
    } catch (err) {
      return '';
    }
    if (url.origin !== location.origin || url.pathname !== '/api/timedtext' || !url.searchParams.has(MARKER_PARAM)) return '';

    const fmt = url.searchParams.get('fmt') === 'srv3' ? 'srv3' : 'json3';
    const own = url.searchParams.get('v') === state.videoId && idInURL() === state.videoId;
    const key = own ? fmt : `${fmt}-empty`;
    if (!state.blobUrls[key]) {
      const events = own ? mergeOverlaps(state.cues) : [];
      const body = fmt === 'srv3' ? buildSrv3(events) : buildJson3(events);
      const type = fmt === 'srv3' ? 'text/xml' : 'application/json';
      state.blobUrls[key] = URL.createObjectURL(new Blob([body], { type: `${type}; charset=utf-8` }));
    }
    return state.blobUrls[key];
  }

  function revokeBlobUrls() {
    Object.values(state.blobUrls).forEach((url) => URL.revokeObjectURL(url));
    state.blobUrls = {};
  }

  function installNetworkHooks() {
    const nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      const localUrl = resolveLocalUrl(url);
      if (!localUrl) return nativeOpen.apply(this, arguments);
      const args = Array.from(arguments);
      args[1] = localUrl;
      return nativeOpen.apply(this, args);
    };

    const nativeFetch = window.fetch;
    if (typeof nativeFetch === 'function') {
      window.fetch = function (input) {
        const localUrl = resolveLocalUrl(input instanceof Request ? input.url : input);
        return localUrl ? nativeFetch.call(window, localUrl) : nativeFetch.apply(window, arguments);
      };
    }
  }

  function isLocalLanguageRecord(value) {
    try {
      return JSON.parse(value).data === TRACK_LANG;
    } catch (err) {
      return false;
    }
  }

  function installStickyLanguageGuard() {
    const nativeSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key !== STICKY_LANGUAGE_KEY || !isLocalLanguageRecord(value)) nativeSetItem.apply(this, arguments);
    };
  }


  function getPlayer() {
    return document.getElementById('movie_player');
  }

  function isAdShowing(player) {
    return !!(player && player.classList.contains('ad-showing'));
  }

  function currentVideoId(player) {
    try {
      return (player.getVideoData() || {}).video_id || '';
    } catch (err) {
      return '';
    }
  }

  function contentSettledCheck(player) {
    let since = 0;
    return () => {
      const onContent = !isAdShowing(player) && player.getPresentingPlayerType?.() !== 2
        && [1, 2].includes(player.getPlayerState());
      if (!onContent) since = 0;
      else if (!since) since = Date.now();
      return since > 0 && Date.now() - since >= AD_SETTLE_MS;
    };
  }

  function responseHasLocalTrack(response) {
    const tracks = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    return Array.isArray(tracks) && tracks.some((track) => track && track.vssId === TRACK_VSS_ID);
  }

  function tracklistHasLocalTrack(player) {
    try {
      const list = player.getOption('captions', 'tracklist');
      return Array.isArray(list) && list.some((track) => track && track.vss_id === TRACK_VSS_ID);
    } catch (err) {
      return false;
    }
  }

  function playbackId(player) {
    try {
      return (player.getVideoData() || {}).cpn || '';
    } catch (err) {
      return '';
    }
  }

  function localTrackActive(player) {
    try {
      return (player.getOption('captions', 'track') || {}).vss_id === TRACK_VSS_ID;
    } catch (err) {
      return false;
    }
  }

  function showLocalTrack(player) {
    if (localTrackActive(player)) player.setOption('captions', 'reload', true);
    else player.setOption('captions', 'track', { languageCode: TRACK_LANG, vss_id: TRACK_VSS_ID });

  }

  function currentWatchNext(player, videoId) {
    try {
      const data = player.getWatchNextResponse();
      const id = data?.currentVideoEndpoint?.watchEndpoint?.videoId;
      return data && (!id || id === videoId) ? data : null;
    } catch (err) {
      return null;
    }
  }

  function buildLocalTrack(videoId) {
    const url = new URL('/api/timedtext', location.origin);
    url.searchParams.set('v', videoId);
    url.searchParams.set('lang', TRACK_LANG);
    url.searchParams.set('fmt', 'json3');
    url.searchParams.set(MARKER_PARAM, String(state.version));
    return {
      baseUrl: url.toString(),
      name: { simpleText: t('trackName') },
      vssId: TRACK_VSS_ID,
      languageCode: TRACK_LANG,
      isTranslatable: false,
      trackName: '',
    };
  }

  function withLocalTrack(response, startSeconds) {
    const copy = JSON.parse(JSON.stringify(response));

    const startConfig = copy.playerConfig && copy.playerConfig.playbackStartConfig;
    if (startConfig) {
      startConfig.startSeconds = startSeconds;
      startConfig.startPosition = { streamTimeMillis: String(Math.round(startSeconds * 1000)) };
    }

    const captions = copy.captions || (copy.captions = {});
    const renderer = captions.playerCaptionsTracklistRenderer || (captions.playerCaptionsTracklistRenderer = {});
    const tracks = renderer.captionTracks || (renderer.captionTracks = []);
    const track = buildLocalTrack(copy.videoDetails.videoId);

    let index = tracks.findIndex((item) => item && item.vssId === TRACK_VSS_ID);
    if (index >= 0) tracks[index] = track;
    else index = tracks.push(track) - 1;

    if (Array.isArray(renderer.audioTracks) && renderer.audioTracks.length) {
      renderer.audioTracks.forEach((audio) => {
        audio.captionTrackIndices = audio.captionTrackIndices || [];
        if (!audio.captionTrackIndices.includes(index)) audio.captionTrackIndices.push(index);
      });
    } else {
      renderer.audioTracks = [{ captionTrackIndices: tracks.map((_, i) => i) }];
      renderer.defaultAudioTrackIndex = 0;
    }
    renderer.translationLanguages = renderer.translationLanguages || [];
    return copy;
  }

  function waitFor(condition, timeoutMs, isPaused) {
    return new Promise((resolve) => {
      const startedAt = Date.now();
      let last = startedAt;
      let counted = 0;
      const tick = () => {
        let done = false;
        try {
          done = condition();
        } catch (err) {}
        if (done) return resolve(true);

        const now = Date.now();
        if (!(isPaused && isPaused())) counted += now - last;
        last = now;
        if (counted >= timeoutMs || now - startedAt >= WAIT_LIMIT_MS) return resolve(false);
        setTimeout(tick, POLL_MS);
      };
      tick();
    });
  }

  function installCaptionActionWatch() {
    const onCaptionControl = (target) => target instanceof Element && !!target.closest('.ytp-subtitles-button, .ytp-settings-menu');
    const mark = () => {
      state.captionActionAt = Date.now();
    };
    document.addEventListener('click', (event) => {
      if (onCaptionControl(event.target)) mark();
    }, true);
    document.addEventListener('keydown', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const typing = !!target && (target.isContentEditable || !!target.closest('input, textarea'));
      const cKey = !typing && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key || '').toLowerCase() === 'c';
      if (cKey || onCaptionControl(target)) mark();
    }, true);
  }

  function idInURL() {
    return location.pathname === '/watch' ? new URL(location.href).searchParams.get('v') : '';
  }

  function report(status) {
    document.dispatchEvent(new CustomEvent('lcc:status', {detail:status}));
  }

  // Reapply a copy, including watch-next data so chapters and the queue survive.
  // Never apply to an ad or to the previous player during a SPA transition.
  async function apply(player, token) {
    const id = state.videoId;
    const stale = () => token !== generation || idInURL() !== id
      || getPlayer() !== player || (currentVideoId(player) && currentVideoId(player) !== id);
    const ad = () => isAdShowing(player);
    busy = true;
    try {
      if (ad()) {
        report('ad');
        const settled = contentSettledCheck(player);
        if (!await waitFor(() => stale() || settled(), WAIT_LIMIT_MS) || stale()) return;
      }
      const response = player.getPlayerResponse();
      if (response?.videoDetails?.videoId !== id || stale()) return;
      if (response.videoDetails.isLive || response.videoDetails.isUpcoming ||
          (response.playabilityStatus && response.playabilityStatus.status !== 'OK')) {
        report('unsupported');
        return;
      }
      const wasLocal = localTrackActive(player);
      if (!responseHasLocalTrack(response) || !tracklistHasLocalTrack(player)) {
        const mode = player.getPlayerState();
        if (mode === 0) return; // Do not restart a finished video.
        const paused = mode !== 1 && mode !== 3;
        const start = player.getCurrentTime() || 0;
        const rate = player.getPlaybackRate?.();
        const volume = player.getVolume?.();
        const muted = player.isMuted?.();
        const vars = {raw_player_response:withLocalTrack(response, start), start};
        const next = currentWatchNext(player, id);
        if (next) vars.raw_watch_next_response = next;
        report('loading');
        player.loadVideoByPlayerVars(vars);
        const ready = await waitFor(() => {
          if (stale()) return true;
          if (ad()) return false;
          if (paused && player.getPlayerState() === 1) player.pauseVideo();
          return tracklistHasLocalTrack(player) && [1,2].includes(player.getPlayerState());
        }, 10000, ad);
        if (stale()) return;
        if (!ready) throw Error('CC unavailable');
        if (rate && player.getPlaybackRate?.() !== rate) player.setPlaybackRate?.(rate);
        if (Number.isFinite(volume) && player.getVolume?.() !== volume) player.setVolume?.(volume);
        if (muted === true && !player.isMuted?.()) player.mute?.();
        if (muted === false && player.isMuted?.()) player.unMute?.();
      }
      if (stale()) return;
      playerSeen = player;
      activePlayback = playbackId(player);
      report('ready');
      if (!requested && !wasLocal) return;
      const since = Date.now();
      showLocalTrack(player);
      // YouTube can re-select the default language just after startup.
      // An explicit CC/menu/keyboard gesture always wins.
      await waitFor(() => {
        if (stale() || state.captionActionAt >= since) return true;
        if (!ad() && !localTrackActive(player)) showLocalTrack(player);
        return false;
      }, 3500, ad);
    } catch {
      if (!stale()) report('failed');
    } finally {
      if (token === generation) busy = false;
    }
  }

  function reconcile() {
    if (busy || !state.cues.length || idInURL() !== state.videoId) return;
    const p = getPlayer();
    if (!p?.getPlayerResponse || !p.loadVideoByPlayerVars || currentVideoId(p) !== state.videoId) return;
    if (p === playerSeen && playbackId(p) === activePlayback && responseHasLocalTrack(p.getPlayerResponse())) return;
    if (Date.now() - lastApply > 60000) attempts = 0;
    if (attempts >= 3 || Date.now() - lastApply < 1200) return;
    attempts++;
    lastApply = Date.now();
    apply(p, generation);
  }

  // One-way, unprivileged bridge. Never accept queries for the library from page code.
  document.addEventListener('lcc:video', event => {
    if (typeof event.detail !== 'string') return;
    let data;
    try { data = JSON.parse(event.detail); } catch { return; }
    if (!data || data.id !== (idInURL() || '') || !Array.isArray(data.cues)) return;
    generation++;
    const p = getPlayer();
    if (!data.cues.length && p && currentVideoId(p) === state.videoId && localTrackActive(p)) {
      p.setOption('captions', 'track', {});
    }
    busy = false;
    revokeBlobUrls();
    state.videoId = data.id;
    state.cues = data.cues.map(([start,end,text]) => ({start,end,text}));
    state.version++;
    playerSeen = null;
    requested = data.select;
    lastApply = attempts = 0;
    reconcile();
  });
  installNetworkHooks();
  installStickyLanguageGuard();
  installCaptionActionWatch();
  window.addEventListener('yt-navigate-finish', reconcile, true);
  setInterval(reconcile, 1000);
})();
