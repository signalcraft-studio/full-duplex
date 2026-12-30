/* Full Duplex bot panel for /launches/flight/ (preview).
   "Who's launching what": the fleet bot for the selected launch, with the phone networks linked to that
   fleet underneath. Each network card is a button; activating it flips the card to show that network's
   services, read from data/tracker.json at run time. Nothing here is hardcoded from the tracker.
   Loaded by a small hook at the end of launches/flight/index.html. Listens for the page's 'fd:flight' event. */
(function () {
  'use strict';
  var sec = document.querySelector('section.fl');
  var hud = document.getElementById('fl-hud');
  var dataEl = document.getElementById('fl-data');
  if (!sec || !hud || !dataEl || document.getElementById('bp')) return;
  var BASE = sec.getAttribute('data-base') || '../../';
  var D; try { D = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var IMG = BASE + 'assets/bot-panel/img/';

  /* Design-only data: bot colours and where each network's own phone list lives (checked against /check/ on 29 Dec 2026). */
  var NET = {
    'United States|T-Mobile': { c: '#e20074', img: 'net-united-states-t-mobile', phones: ['check/t-satellite/', 'T-Satellite phone list'], name: 'T-Mobile' },
    'United States|AT&T': { c: '#00a8e0', img: 'net-united-states-at-t' },
    'Canada|Rogers': { c: '#da291c', img: 'net-canada-rogers' },
    'Canada|Telus': { c: '#4b286d', img: 'net-canada-telus' },
    'United Kingdom|Virgin Media O2': { c: '#0050ff', img: 'net-united-kingdom-virgin-media-o2', phones: ['check/#phones-united-kingdom-virgin-media-o2', 'O2 compatible phones'], name: 'O2' },
    'United Kingdom|VodafoneThree': { c: '#e60000', img: 'net-united-kingdom-vodafonethree' },
    'New Zealand|One NZ': { c: '#00c389', img: 'net-new-zealand-one-nz', phones: ['check/#phones-new-zealand-one-nz', 'One NZ compatible phones'] },
    'New Zealand|Spark': { c: '#5f259f', img: 'net-new-zealand-spark' },
    'New Zealand|2degrees': { c: '#1d4ed8', img: 'net-new-zealand-2degrees' },
    'Japan|KDDI (au)': { c: '#ff9e00', img: 'net-japan-kddi-au', phones: ['check/#phones-japan-kddi', 'KDDI (au) compatible phones'] },
    'Japan|SoftBank; NTT docomo': { c: '#8d99ae', img: 'net-japan-softbank-ntt-docomo' },
    'Japan|Rakuten Mobile': { c: '#bf0000', img: 'net-japan-rakuten-mobile' },
    'Australia|Telstra': { c: '#ff6a00', img: 'net-australia-telstra', phones: ['check/#phones-australia-telstra', 'Telstra compatible phones'] },
    'Australia|Optus': { c: '#3b5bdb', img: 'net-australia-optus' },
    'Philippines|Globe': { c: '#1f4fa3', img: 'net-philippines-globe' },
    'Philippines|Smart (PLDT)': { c: '#0b8f4d', img: 'net-philippines-smart-pldt' },
    'Ukraine|Kyivstar': { c: '#00a8ff', img: 'net-ukraine-kyivstar' },
    'Chile|Entel': { c: '#ff5a00', img: 'net-chile-entel' },
    'Peru|Entel': { c: '#0a3d91', img: 'net-peru-entel', phones: ['check/#phones-peru-entel', 'Entel compatible phones'] },
    'Switzerland|Salt': { c: '#6aa832', img: 'net-switzerland-salt' },
    'Spain|Orange España (formerly MasOrange)': { c: '#ff7900', img: 'net-spain-orange-espana-formerly-masorange' },
    '41 countries|Various MNOs, MVNOs and device partners': { c: '#f472b6', img: 'net-41-countries-various-mnos-mvnos-and-device-partners' },
    '60 countries (contracts)|57 MNO contracts (Elveo CEO, Dec 2026)': { c: '#34d399', img: 'net-60-countries-contracts-57-mno-contracts-elveo-ceo-dec-2026' },
    'Bangladesh|Banglalink (VEON)': { c: '#f26522', img: 'net-bangladesh-banglalink-veon' },
    'Kazakhstan|Beeline Kazakhstan (VEON)': { c: '#d9ad00', img: 'net-kazakhstan-beeline-kazakhstan-veon' },
    'Uganda|Airtel Uganda': { c: '#ed1c24', img: 'net-uganda-airtel-uganda' },
    'DR Congo|Airtel DRC (Airtel Africa)': { c: '#d4145a', img: 'net-dr-congo-airtel-drc-airtel-africa' },
    'Kenya|Airtel Kenya (Airtel Africa)': { c: '#c8102e', img: 'net-kenya-airtel-kenya-airtel-africa' },
    'Seychelles|Airtel Seychelles (Airtel Africa)': { c: '#b3123c', img: 'net-seychelles-airtel-seychelles-airtel-africa' },
    'Brazil|Vivo (Telefônica Brasil)': { c: '#660099', img: 'net-brazil-vivo-telefonica-brasil' },
    'Brazil|Brisanet; Unifique; Iez! Telecom; Amazônia 5G': { c: '#0e7490', img: 'net-brazil-brisanet-unifique-iez-telecom-amazonia-5g' },
    'France|Orange': { c: '#ff7900', img: 'net-france-orange', phones: ['check/#phones-france-orange', 'Orange compatible phones'] },
    'Saudi Arabia|stc': { c: '#7b2cbf', img: 'net-saudi-arabia-stc' },
    'Costa Rica|Liberty Costa Rica (Liberty Latin America)': { c: '#f58220', img: 'net-costa-rica-liberty-costa-rica-liberty-latin-america' },
    'Panama|+Móvil (Cable & Wireless Panamá)': { c: '#e4002b', img: 'net-panama-movil-cable-wireless-panama' },
    'Mongolia|Mobicom': { c: '#d32f2f', img: 'net-mongolia-mobicom' },
    'Italy|Fastweb + Vodafone': { c: '#d4a900', img: 'net-italy-fastweb-vodafone' },
    'Zambia|MTN Zambia': { c: '#d4a900', img: 'net-zambia-mtn-zambia' },
    'Hungary|One Magyarország': { c: '#00a19a', img: 'net-hungary-one-magyarorszag' },
    'Albania|One Albania (4iG)': { c: '#00b3a4', img: 'net-albania-one-albania-4ig' }
  };
  var COUNTRY_SLUG = { 'United States': 'united-states', 'Canada': 'canada', 'United Kingdom': 'united-kingdom', 'New Zealand': 'new-zealand', 'Japan': 'japan', 'Australia': 'australia', 'Philippines': 'philippines', 'Ukraine': 'ukraine', 'Chile': 'chile', 'Peru': 'peru', 'Switzerland': 'switzerland', 'Spain': 'spain', 'Bangladesh': 'bangladesh', 'Kazakhstan': 'kazakhstan', 'Uganda': 'uganda', 'DR Congo': 'dr-congo', 'Kenya': 'kenya', 'Seychelles': 'seychelles', 'Brazil': 'brazil', 'France': 'france', 'Saudi Arabia': 'saudi-arabia', 'Costa Rica': 'costa-rica', 'Panama': 'panama', 'Mongolia': 'mongolia', 'Italy': 'italy', 'Zambia': 'zambia', 'Hungary': 'hungary', 'Albania': 'albania' };
  var STATUS = { live: 'Live', trial: 'Trial', announced: 'Announced' };
  var ORDER = { live: 0, trial: 1, announced: 2 };
  var SVC = [['texts', 'Texts (SMS/MMS/RCS)'], ['apps', 'Apps & light data'], ['app_calls', 'Calls through apps'], ['emergency', 'Emergency']];
  var MILITARY = /\b(ussf|nrol|sda|wsf-m\d?|sicral|skynet|gps iii|sgs|stp-|x-37b|milstar|aehf|wgs)\b/i;
  var SHOW = 6;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }
  function meta(r) { return NET[r.country + '|' + r.operator] || { c: '#9fb0c3', img: '' }; }
  function nameOf(r) { var m = meta(r); return m.name || r.operator; }

  function kindOf(L) {
    var net = L.net || '', tc = L.tc || '';
    if (net === 'starlink' || tc === 'sl') return L.ph ? 'starlink-phone' : 'starlink-broadband';
    if (net === 'ast' || tc === 'ast') return 'ast';
    if (net === 'amazon-leo' || tc === 'leo') return 'amazon';
    if (net === 'globalstar') return 'globalstar';
    if (net === 'lynk' || net === 'elveo') return 'lynk';
    if (net === 'skylo') return 'skylo';
    if (MILITARY.test(L.m || '')) return 'military';
    return 'other';
  }
  var FLEET = {
    'starlink-phone': { bot: 'fleet-starlink', label: 'Satellite fleet', name: 'Starlink', op: 'SpaceX', c: '#00cfff', sat: 'Starlink', alt: 'Starlink fleet bot with twin solar wings' },
    'starlink-broadband': { bot: 'fleet-broadband', label: 'Broadband fleet', name: 'Starlink broadband', op: 'SpaceX', c: '#8fdbff', sat: 'Starlink', alt: 'Starlink broadband bot holding a small flat portable dish' },
    'ast': { bot: 'fleet-ast', label: 'Satellite fleet', name: 'AST SpaceMobile', op: 'AST SpaceMobile', c: '#ff9a3c', sat: 'AST SpaceMobile', alt: 'AST SpaceMobile fleet bot with a large array panel' },
    'amazon': { bot: 'fleet-amazon', label: 'Broadband fleet', name: 'Amazon Leo', op: 'Amazon', c: '#fde047', sat: null, alt: 'Amazon Leo fleet bot' },
    'globalstar': { bot: 'fleet-globalstar', label: 'Satellite fleet', name: 'Globalstar', op: 'Globalstar', c: '#a78bfa', sat: 'Globalstar', alt: 'Globalstar fleet bot' },
    'lynk': { bot: 'fleet-lynk', label: 'Satellite fleet', name: 'Lynk', op: 'Elveo Mobile', c: '#34d399', sat: 'Elveo', alt: 'Lynk fleet bot' },
    'skylo': { bot: 'fleet-skylo', label: 'Satellite network', name: 'Skylo', op: 'Skylo', c: '#f472b6', sat: 'Skylo', alt: 'Skylo bot' },
    'military': { bot: 'fleet-camo', label: 'Military launch', name: 'Military mission', op: null, c: '#b8c48a', sat: null, alt: 'Military bot in generic camouflage' },
    'other': { bot: 'fleet-dummy', label: 'Orbital mission', name: 'Other payload', op: null, c: '#cbd5e1', sat: null, alt: 'Generic mission bot in crash-test grey with yellow markings' }
  };

  var panel = document.createElement('aside');
  panel.id = 'bp'; panel.className = 'bp'; panel.setAttribute('aria-labelledby', 'bp-h');
  var fs = hud.querySelector('.fs');
  if (fs && fs.nextSibling) hud.insertBefore(panel, fs.nextSibling); else hud.appendChild(panel);
  hud.classList.add('bp-on');

  var tracker = null, trackerFailed = false, current = null;

  function currentLaunch() {
    var q = new URLSearchParams(location.search).get('l');
    var sel = document.getElementById('fl-sel');
    var key = (sel && sel.value) || q;
    var L = D.l[0];
    for (var i = 0; i < D.l.length; i++) if (D.l[i].s === key || D.l[i].id === key) L = D.l[i];
    if (!key && q) { for (var j = 0; j < D.l.length; j++) if (D.l[j].s === q) L = D.l[j]; }
    return L;
  }

  function rowsFor(kind) {
    if (!tracker) return [];
    var f = FLEET[kind];
    if (!f.sat) return [];
    return tracker.rows.filter(function (r) { return (r.satellite || '').indexOf(f.sat) === 0 || (f.sat === 'Starlink' && /^Starlink/.test(r.satellite || '')); })
      .sort(function (a, b) { return (ORDER[a.status] == null ? 3 : ORDER[a.status]) - (ORDER[b.status] == null ? 3 : ORDER[b.status]); });
  }

  function stated(v) { return v != null && String(v).trim() !== '' && !/^not stated/i.test(String(v).trim()); }
  function active(r, k) { var v = r.caps && r.caps[k]; return r.status === 'live' && stated(v) && !/^no\b/i.test(String(v).trim()); }

  function statusPill(r) { return '<span class="bp-status bp-' + esc(r.status) + '"><i aria-hidden="true"></i>' + esc(STATUS[r.status] || r.status) + '</span>'; }

  function backHTML(r, id) {
    var m = meta(r), caps = r.caps || {};
    var nActive = 0, nKnown = 0;
    SVC.forEach(function (s) { if (stated(caps[s[0]])) nKnown++; if (active(r, s[0])) nActive++; });
    var summary;
    if (r.status !== 'live') summary = 'Not live yet: ' + (STATUS[r.status] || r.status).toLowerCase();
    else if (!nKnown) summary = 'Services not listed in our tracker yet';
    else summary = nActive + ' of ' + SVC.length + ' bolt-ons active';
    var lis = SVC.map(function (s) {
      var v = caps[s[0]], on = active(r, s[0]);
      var tag = on ? '<span class="bp-tag bp-on">Active</span>' : (r.status !== 'live' ? '<span class="bp-tag">' + esc(STATUS[r.status] || r.status) + '</span>' : (!stated(v) ? '<span class="bp-tag">Not stated</span>' : (/^no\b/i.test(v) ? '<span class="bp-tag">No</span>' : '<span class="bp-tag">Listed</span>')));
      return '<li class="bp-svc"><div class="bp-svc-h"><b>' + s[1] + '</b>' + tag + '</div><p>' + esc(stated(v) ? v : 'Not stated') + '</p></li>';
    }).join('');
    var links = [];
    if (m.phones) links.push('<a href="' + BASE + m.phones[0] + '">' + esc(m.phones[1]) + ' <span aria-hidden="true">→</span></a>');
    var cs = COUNTRY_SLUG[r.country];
    if (cs) links.push('<a href="' + BASE + 'tracker/' + cs + '/">' + esc(r.country) + ' tracker <span aria-hidden="true">→</span></a>');
    return '<div class="bp-back-top"><div><p class="bp-kicker">' + esc(r.country) + '</p><p class="bp-back-name" id="' + id + '-n">' + esc(r.operator) + '</p></div>' +
      '<div class="bp-back-ctl">' + statusPill(r) + '<button type="button" class="bp-flipback" aria-label="Flip back to the ' + esc(nameOf(r)) + ' bot"><span aria-hidden="true">↻</span> Flip back</button></div></div>' +
      '<p class="bp-satpill">' + esc(r.satellite) + '</p>' +
      '<p class="bp-sum"><b>' + esc(summary) + '</b><span>Checked ' + esc(r.checked || (tracker && tracker.last_checked) || 'date not stated') + '</span></p>' +
      '<ul class="bp-svcs">' + lis + '</ul>' +
      '<dl class="bp-dl"><div><dt>Price</dt><dd>' + esc(stated(caps.price) ? caps.price : 'Not stated') + '</dd></div><div><dt>Native voice</dt><dd>' + esc(stated(caps.voice) ? caps.voice : 'Not stated') + '</dd></div></dl>' +
      (links.length ? '<p class="bp-links">' + links.join('') + '</p>' : '');
  }

  function cardHTML(r, i) {
    var m = meta(r), id = 'bp-c' + i;
    var img = m.img ? '<img class="bp-bot" src="' + IMG + m.img + '.webp" width="112" height="162" alt="" loading="lazy" decoding="async">' : '';
    return '<li class="bp-item"><div class="bp-card" style="--cc:' + esc(m.c) + '">' +
      '<button type="button" class="bp-front" id="' + id + '-f" aria-expanded="false" aria-controls="' + id + '-b" aria-label="' + esc(nameOf(r)) + ', ' + esc(r.country) + ', ' + esc(STATUS[r.status] || r.status) + '. Show services">' +
      img + '<span class="bp-fi"><span class="bp-name">' + esc(nameOf(r)) + '</span><span class="bp-country">' + esc(r.country) + '</span>' + statusPill(r) + '<span class="bp-hint">See services <span aria-hidden="true">↻</span></span></span></button>' +
      '<div class="bp-back" id="' + id + '-b" role="region" aria-labelledby="' + id + '-n" hidden></div>' +
      '</div></li>';
  }

  function fleetHTML(L, kind) {
    var f = FLEET[kind];
    var op = f.op ? '<div><dt>Operated by</dt><dd>' + esc(f.op) + '</dd></div>' : '';
    return '<div class="bp-fleet" style="--fc:' + f.c + '"><img class="bp-fleet-bot" src="' + IMG + f.bot + '.webp" width="150" height="150" alt="' + esc(f.alt) + '" decoding="async">' +
      '<div class="bp-fleet-txt"><p class="bp-kicker">' + esc(f.label) + '</p><p class="bp-fleet-name">' + esc(f.name) + '</p>' +
      '<dl class="bp-fleet-dl">' + op + '<div><dt>Launched by</dt><dd>' + esc(L.pv || 'Not stated') + '<span>' + esc(L.r || '') + '</span></dd></div></dl></div></div>';
  }

  function render(L) {
    current = L;
    var kind = kindOf(L), f = FLEET[kind];
    var h = '<h2 id="bp-h" class="bp-h">Who’s launching what</h2>' + fleetHTML(L, kind);
    if (kind === 'starlink-broadband' || kind === 'amazon') h += '<p class="bp-note"><b>This launch does not add phone satellites.</b> ' + esc(L.why || '') + '</p>';
    else if (kind === 'military') h += '<p class="bp-note">Military launch. ' + esc(L.why || '') + '</p>';
    else if (L.why && kind !== 'other') h += '<p class="bp-note">' + esc(L.why) + '</p>';
    else if (kind === 'other') h += '<p class="bp-note">' + esc(L.why || '') + '</p>';

    var rows = rowsFor(kind);
    if (!tracker && !trackerFailed) {
      h += '<p class="bp-loading">Loading network details from our tracker…</p>';
    } else if (trackerFailed) {
      h += '<p class="bp-note">Network details are not available right now. See the <a href="' + BASE + 'tracker/">tracker</a>.</p>';
    } else if (kind === 'military' || kind === 'other' || kind === 'amazon') {
      h += '<p class="bp-none">No phone networks are linked to this launch in our tracker.</p>';
    } else if (rows.length) {
      var title = kind === 'starlink-broadband' ? 'Networks using Starlink’s separate phone satellites' : 'Networks linked to this fleet';
      var sub = kind === 'starlink-broadband' ? 'Shown for reference: these networks use, are testing, or have announced plans to use Starlink’s separate phone satellites.' :
        (kind === 'ast' ? 'These networks are testing this fleet’s phone satellites or have announced plans to use them.' : 'These networks use, are testing, or have announced plans to use this fleet.');
      h += '<div class="bp-nets" style="--fc:' + f.c + '"><h3 class="bp-h3">' + title + '</h3><p class="bp-sub">' + sub + '</p><ul class="bp-grid">';
      rows.forEach(function (r, i) { h += cardHTML(r, i).replace('<li class="bp-item">', '<li class="bp-item' + (i >= SHOW ? ' bp-extra' : '') + '"' + (i >= SHOW ? ' hidden' : '') + '>'); });
      h += '</ul>';
      if (rows.length > SHOW) h += '<button type="button" class="bp-more" aria-expanded="false">Show all ' + rows.length + ' networks <span aria-hidden="true">↓</span></button>';
      var counts = {};
      rows.forEach(function (r) { counts[r.status] = (counts[r.status] || 0) + 1; });
      var parts = ['live', 'trial', 'announced'].filter(function (s) { return counts[s]; }).map(function (s) { return counts[s] + ' ' + STATUS[s].toLowerCase(); });
      h += '<p class="bp-src">' + rows.length + ' tracker ' + (rows.length === 1 ? 'entry' : 'entries') + (parts.length ? ': ' + parts.join(', ') : '') + '. Source: Full Duplex tracker' + (tracker.last_checked ? ', last checked ' + esc(tracker.last_checked) : '') + '.</p></div>';
    } else {
      h += '<p class="bp-none">No phone networks are linked to this launch in our tracker.</p>';
    }
    panel.innerHTML = h;
    panel.setAttribute('data-kind', kind);
  }

  function setFlipped(card, on, focus) {
    var front = card.querySelector('.bp-front'), back = card.querySelector('.bp-back');
    var item = card.parentNode;
    if (on) {
      var idx = +front.id.replace(/\D/g, '');
      var rows = rowsFor(kindOf(current));
      if (!back.innerHTML) back.innerHTML = backHTML(rows[idx], front.id.replace('-f', ''));
      back.hidden = false; front.hidden = true; front.setAttribute('aria-expanded', 'true');
      card.classList.add('bp-flipped'); item.classList.add('bp-wide');
      if (!reduce) { card.classList.remove('bp-anim'); void card.offsetWidth; card.classList.add('bp-anim'); }
      if (focus) back.querySelector('.bp-flipback').focus();
    } else {
      back.hidden = true; front.hidden = false; front.setAttribute('aria-expanded', 'false');
      card.classList.remove('bp-flipped', 'bp-anim'); item.classList.remove('bp-wide');
      if (focus) front.focus();
    }
  }

  panel.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('a')) return;
    var fb = t.closest('.bp-flipback');
    if (fb) { setFlipped(fb.closest('.bp-card'), false, true); return; }
    var more = t.closest('.bp-more');
    if (more) {
      var open = more.getAttribute('aria-expanded') !== 'true';
      [].forEach.call(panel.querySelectorAll('.bp-extra'), function (li) { li.hidden = !open; });
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
      more.innerHTML = open ? 'Show fewer <span aria-hidden="true">↑</span>' : 'Show all ' + rowsFor(kindOf(current)).length + ' networks <span aria-hidden="true">↓</span>';
      return;
    }
    var card = t.closest('.bp-card');
    if (!card) return;
    if (t.closest('.bp-front')) setFlipped(card, true, true);
    else if (t.closest('.bp-back')) setFlipped(card, false, true);
  });
  panel.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var card = e.target.closest('.bp-card');
      if (card && card.classList.contains('bp-flipped')) { e.preventDefault(); setFlipped(card, false, true); }
    }
  });

  function update(L) { render(L || currentLaunch()); }
  document.addEventListener('fd:flight', function (e) { update(e.detail && e.detail.s ? e.detail : null); });
  update(null);

  fetch(BASE + 'data/tracker.json', { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (j) { tracker = j; render(current); })
    .catch(function () { trackerFailed = true; render(current); });
})();
