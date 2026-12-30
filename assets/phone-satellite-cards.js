(() => {
  const gallery = document.querySelector('.pc-gallery');
  if (!gallery) return;
  const track = gallery.querySelector('.pc-track');
  const slides = Array.from(track.querySelectorAll('.pc-slide'));
  const controls = gallery.querySelector('.pc-controls');
  const prev = gallery.querySelector('[data-pc-prev]');
  const next = gallery.querySelector('[data-pc-next]');
  const count = gallery.querySelector('.pc-count');
  const wide = window.matchMedia('(min-width:900px)');
  const reduce = window.matchMedia('(prefers-reduced-motion:reduce)');
  let frame = 0;

  const visible = () => wide.matches ? 2 : 1;
  const current = () => {
    const step = slides[1].offsetLeft - slides[0].offsetLeft;
    const i = Math.round((track.scrollLeft) / step);
    return Math.max(0, Math.min(slides.length - visible(), i));
  };
  const update = () => {
    frame = 0;
    const i = current(), n = visible();
    const label = n === 1
      ? (i + 1) + ' / ' + slides.length
      : (i + 1) + '–' + (i + 2) + ' / ' + slides.length;
    if (count.textContent !== label) count.textContent = label;
    prev.setAttribute('aria-disabled', String(i === 0));
    next.setAttribute('aria-disabled', String(i >= slides.length - n));
  };
  const go = i => {
    i = Math.max(0, Math.min(slides.length - visible(), i));
    track.scrollTo({
      left: slides[i].offsetLeft - slides[0].offsetLeft,
      behavior: reduce.matches ? 'auto' : 'smooth'
    });
  };
  const move = dir => {
    const n = visible();
    if (n === 1) go(current() + dir);
    else go(dir > 0 ? slides.length - n : 0);
  };

  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  gallery.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
    else if (e.target === track && e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.target === track && e.key === 'End') { e.preventDefault(); go(slides.length - 1); }
  });
  track.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(update);
  }, {passive: true});
  window.addEventListener('resize', update);
  controls.hidden = false;
  update();
})();
