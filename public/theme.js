// Runs before the first paint so the page never flashes in the wrong theme.
(function () {
  var pref = 'system'
  try { pref = localStorage.getItem('chat-theme') || 'system' } catch (e) {}
  var dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]').content = dark ? '#0e1017' : '#e7e9e3'
  try { var a = localStorage.getItem('chat-accent'); if (/^#[0-9a-f]{6}$/.test(a)) document.documentElement.style.setProperty('--accent', a) } catch (e) {}
})()
