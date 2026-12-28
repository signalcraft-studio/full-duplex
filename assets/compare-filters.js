/* /compare/ live-service card filters (country/network search, satellite partner, capability). Progressive enhancement: the bar is hidden in the HTML and shown here. */
(function () {
  var bar = document.getElementById('cmp-filters'), wrap = document.getElementById('cmp-live');
  if (!bar || !wrap) return;
  var rows = [].slice.call(wrap.querySelectorAll('tbody tr'));
  var q = document.getElementById('cmp-q'), count = document.getElementById('cmp-count');
  var empty = document.getElementById('cmp-empty'), clear = document.getElementById('cmp-clear');
  var pchips = [].slice.call(bar.querySelectorAll('.cmp-chip[data-partner]'));
  var cchips = [].slice.call(bar.querySelectorAll('.cmp-chip[data-cap]'));
  var total = rows.length, partner = '', caps = [];
  function norm(s) { return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }
  function apply() {
    var term = norm(q.value), n = 0;
    rows.forEach(function (tr) {
      var on = (!partner || tr.getAttribute('data-partner') === partner) &&
        (!term || norm(tr.getAttribute('data-find')).indexOf(term) > -1);
      if (on && caps.length) {
        var has = ' ' + (tr.getAttribute('data-caps') || '') + ' ';
        on = caps.every(function (k) { return has.indexOf(' ' + k + ' ') > -1; });
      }
      tr.hidden = !on; if (on) n++;
    });
    pchips.forEach(function (c) { c.setAttribute('aria-pressed', String(c.getAttribute('data-partner') === partner)); });
    cchips.forEach(function (c) { c.setAttribute('aria-pressed', String(caps.indexOf(c.getAttribute('data-cap')) > -1)); });
    var active = !!partner || !!term || caps.length > 0;
    count.textContent = 'Showing ' + n + ' of ' + total + ' live services';
    empty.hidden = n > 0;
    clear.hidden = !active;
  }
  function reset() { partner = ''; caps = []; q.value = ''; apply(); q.focus({ preventScroll: true }); }
  pchips.forEach(function (c) { c.addEventListener('click', function () { partner = c.getAttribute('data-partner'); apply(); }); });
  cchips.forEach(function (c) {
    c.addEventListener('click', function () {
      var k = c.getAttribute('data-cap'), i = caps.indexOf(k);
      if (i > -1) caps.splice(i, 1); else caps.push(k);
      apply();
    });
  });
  q.addEventListener('input', apply);
  q.addEventListener('search', apply);
  clear.addEventListener('click', reset);
  [].forEach.call(document.querySelectorAll('[data-clear]'), function (b) { b.addEventListener('click', reset); });
  bar.hidden = false;
  apply();
})();
