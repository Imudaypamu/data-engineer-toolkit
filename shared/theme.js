/* Follows the system light/dark setting. */
(function () {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = () => document.body && document.body.classList.toggle('dark', mq.matches);
  if (document.body) apply(); else document.addEventListener('DOMContentLoaded', apply);
  mq.addEventListener('change', apply);
})();
