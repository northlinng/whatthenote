// Закладка растёт по мере чтения, колонтитул называет открытую главу.
const head = document.querySelector('.running');
const chapters = [...document.querySelectorAll('.chapter')];
const update = () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  document.documentElement.style.setProperty('--read', max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0);
  const now = chapters.findLast((c) => c.getBoundingClientRect().top < 60 && c.getBoundingClientRect().bottom > 60);
  if (now) head.textContent = now.dataset.title;
  head.classList.toggle('on', !!now);
};
addEventListener('scroll', update, { passive: true });
addEventListener('resize', update);
update();
