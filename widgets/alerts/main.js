// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Market Day: seasonal palettes, theme CSS variables, icons and readable name colours.
var MD = (function () {
  var root = document.documentElement;
  var SEASONS = {
    spring: ['#B8456C', '#5E9A45', '#B58A58'],
    summer: ['#C0392E', '#4C8A3C', '#B07A45'],
    autumn: ['#B8571A', '#7E8A32', '#A8703E'],
    winter: ['#3A6896', '#4F8A78', '#9C7A58']
  };

  function rgb(hex) {
    var h = String(hex || '#C0392E').replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return [192, 57, 46];
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); });
  }

  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }

  function palette(f) {
    var s = (f && f.season) || 'summer';
    var c = SEASONS[s] || SEASONS.summer;
    var acc = f && f.accent ? String(f.accent).trim() : '';
    var g = (acc && acc.toLowerCase() !== '#c0392e') ? acc : c[0];
    return { season: s, g: g, leaf: c[1], wood: c[2] };
  }

  function theme(f) {
    f = f || {};
    var p = palette(f);
    var gc = rgb(p.g);
    var pa = (f.plateOpacity == null ? 96 : +f.plateOpacity) / 100;
    var sc = (+f.textSize || 100) / 100;
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--g', p.g);
    set('--gi', lum(gc) > 0.45 ? '#3A2A1A' : '#FFFFFF');
    set('--g50', 'rgba(' + gc.join(',') + ',0.5)');
    set('--g45', 'rgba(' + gc.join(',') + ',0.45)');
    set('--leaf', p.leaf);
    set('--wood', p.wood);
    set('--ink', '#3A2A1A');
    set('--pa', String(pa));
    set('--plate', 'rgba(255,248,230,' + pa + ')');
    set('--s', String(sc));
  }
  Kit.onFields(theme);

  var ICON_PATHS = {
    follow: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
    sub: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
    paid: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5v9M9.6 10.4c0-1.6 4.8-1.6 4.8 0S9.6 12.4 9.6 14s4.8 1.6 4.8 0',
    cheer: 'M12 3l8 6-8 12L4 9zM4 9h16M9 9l3 12 3-12',
    raid: 'M5 21V4M5 5h13l-3 4.5 3 4.5H5',
    redeem: 'M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20M12 7.5C8.5 7.5 8 3.5 11 4.5c1 .5 1 3 1 3zM12 7.5c3.5 0 4-4 1-3-1 .5-1 3-1 3z',
    bubble: 'M4 5h16v11H11l-4 4v-4H4z',
    summer: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
    autumn: 'M5 19C5 9 11 4 20 4c0 9-5 15-15 15zM5 19L14 10',
    winter: 'M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5',
    spring: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 9c-2-4-1-6 0-7 1 1 2 3 0 7zM12 15c2 4 1 6 0 7-1-1-2-3 0-7zM9 12c-4-2-6-1-7 0 1 1 3 2 7 0zM15 12c4 2 6 1 7 0-1-1-3-2-7 0z'
  };

  function iconPath(name) {
    return ICON_PATHS[name] || ICON_PATHS.follow;
  }

  function iconSvg(name, size, strokeWidth, color) {
    var sz = size || 28;
    var sw = strokeWidth || 2;
    var col = color || 'currentColor';
    return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="' + col + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + iconPath(name) + '"/></svg>';
  }

  // High-contrast warm market ink colours for viewer names on cream plates
  var NAME_COLOURS = ['#8F2A1A', '#2F5F7A', '#2F5F25', '#7D5200', '#6A2F7A', '#8A2B45'];
  function nameColour(n) {
    var s = String(n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAME_COLOURS[h % NAME_COLOURS.length];
  }

  return {
    SEASONS: SEASONS,
    palette: palette,
    iconPath: iconPath,
    iconSvg: iconSvg,
    nameColour: nameColour
  };
})();

// Market Day alerts: hanging wood-crate stall sign that swings down on its ropes.
var sign = document.getElementById('sign');
var badge = document.getElementById('badge');
var tagEl = document.getElementById('tag');
var amtEl = document.getElementById('amt');
var whoEl = document.getElementById('who');
var verbEl = document.getElementById('verb');
var noteEl = document.getElementById('note');

var DEFAULTS = {
  follow: { text: 'New follow', verb: 'wandered into the market', note: 'grab a basket!' },
  sub: { text: 'New sub', verb: 'subscribed at the stall', note: 'a seat at the best stall' },
  paid: { text: 'Donation', verb: 'sent a donation', note: 'for the seed fund!' },
  cheer: { text: 'Cheer', verb: 'cheered with bits', note: 'ripe and ready!' },
  raid: { text: 'Raid', verb: 'arrived with a cart', note: 'plenty of room by the apples' },
  redeem: { text: 'Redeem', verb: 'redeemed', note: 'fresh from the market cart!' }
};

Kit.alerts({
  outMs: 420,
  show: function (e, k, f) {
    var d = DEFAULTS[k] || DEFAULTS.follow;
    badge.innerHTML = MD.iconSvg(k, 48, 1.9, 'currentColor');
    tagEl.textContent = f[k + 'Text'] || d.text;
    whoEl.textContent = Kit.name(e);

    // Chalkboard price/amount tag (no F4 sub tier; months only via Kit.amount)
    var pill = '';
    if (k === 'paid' || k === 'cheer' || k === 'redeem') {
      pill = Kit.amount(e);
    } else if (k === 'raid') {
      pill = (e.kind && e.kind.viewers ? e.kind.viewers : 0) + ' ' + (f.raidUnit || 'people');
    } else if (k === 'sub') {
      pill = Kit.amount(e);
    }
    amtEl.textContent = pill;

    // Action line
    var verb = f[k + 'Verb'] || d.verb;
    if (k === 'redeem') {
      var reward = e.headline || e.text || 'a reward';
      verbEl.textContent = verb + ' ' + reward;
    } else {
      verbEl.textContent = verb;
    }

    // Chalk note: viewer's message (if enabled and distinct from redeem headline) or default note
    var hasUserText = f.showMessage !== false && e.text && (k !== 'redeem' || e.text !== e.headline);
    if (hasUserText) {
      noteEl.innerHTML = Kit.message(e, '1em');
    } else {
      noteEl.textContent = f[k + 'Note'] != null ? f[k + 'Note'] : d.note;
    }

    sign.classList.remove('on', 'out');
    void sign.offsetWidth;
    sign.classList.add('on');
  },
  hide: function () {
    sign.classList.remove('on');
    void sign.offsetWidth;
    sign.classList.add('out');
  }
});
