/*
 * Terressamation frame protection for static hosting (GitHub Pages).
 * Static hosts cannot send X-Frame-Options or a CSP frame-ancestors header,
 * and meta CSP ignores frame-ancestors. This script hides the app when another
 * site embeds it, tries to navigate the top window out of the frame, and
 * shows a plain notice if the browser blocks that navigation.
 */
(function () {
  'use strict';

  if (window.top === window.self) return;

  var root = document.documentElement;
  try {
    root.style.display = 'none';
  } catch (error) {
    /* ignore */
  }

  var leftFrame = false;
  try {
    if (window.top && window.top.location) {
      window.top.location = window.self.location.href;
      leftFrame = true;
    }
  } catch (error) {
    leftFrame = false;
  }

  function showNotice() {
    try {
      if (document.getElementById('frame-bust-notice')) return;
      var mount = document.getElementById('root');
      if (mount) mount.textContent = '';
      var notice = document.createElement('main');
      notice.id = 'frame-bust-notice';
      notice.setAttribute('role', 'alert');
      notice.style.maxWidth = '40rem';
      notice.style.margin = '10vh auto';
      notice.style.padding = '1.5rem';
      notice.style.fontFamily = 'system-ui, -apple-system, Segoe UI, sans-serif';
      notice.style.color = '#1c1a17';
      notice.style.background = '#f4f0e7';
      notice.style.border = '2px solid #1c1a17';
      notice.style.borderRadius = '12px';
      var heading = document.createElement('h1');
      heading.style.fontSize = '1.4rem';
      heading.style.margin = '0 0 0.75rem';
      heading.textContent = 'This page cannot be shown inside another site.';
      var copy = document.createElement('p');
      copy.style.margin = '0 0 1rem';
      copy.style.lineHeight = '1.5';
      copy.textContent = 'For your safety, Terressamation does not open inside frames. Open it directly instead:';
      var link = document.createElement('a');
      link.href = window.self.location.href;
      link.target = '_top';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open Terressamation directly';
      link.style.display = 'inline-block';
      link.style.padding = '0.65rem 1rem';
      link.style.background = '#1c1a17';
      link.style.color = '#ffffff';
      link.style.textDecoration = 'none';
      link.style.borderRadius = '999px';
      notice.appendChild(heading);
      notice.appendChild(copy);
      notice.appendChild(link);
      document.body.appendChild(notice);
      root.style.display = '';
    } catch (error) {
      /* leave the page hidden if the notice cannot be shown */
    }
  }

  if (leftFrame) {
    window.setTimeout(showNotice, 600);
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showNotice, { once: true });
  } else {
    showNotice();
  }
})();
