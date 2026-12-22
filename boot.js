// Runs before the first paint: applies the saved theme, accent and language without a flash.
(function () {
  var p = window.__facetPrefs
  if (!p) try { p = JSON.parse(localStorage.getItem('facet.prefs') || 'null') } catch (e) { p = null }
  p = p || {}
  var d = document.documentElement
  if (p.theme === 'light' || p.theme === 'dark') d.dataset.theme = p.theme
  d.dataset.accent = p.accent || 'ruby'
  d.lang = p.lang === 'en' ? 'en' : 'ru'
  if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.facet) d.dataset.shell = 'mac'
})()
