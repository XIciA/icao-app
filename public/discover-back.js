const back = document.createElement('a');
back.href = '/discover';
back.setAttribute('aria-label', '返回发现');
back.style.cssText = `
  position: fixed; top: max(8px, env(safe-area-inset-top)); left: max(14px, env(safe-area-inset-left));
  display: grid; place-items: center; width: 40px; height: 40px; z-index: 30;
  border: 1px solid rgba(255,255,255,.85); border-radius: 50%; color: #1d1d1f;
  background: rgba(255,255,255,.76); backdrop-filter: blur(26px) saturate(185%);
  box-shadow: 0 6px 28px rgba(15,23,42,.10), 0 0 0 .5px rgba(15,23,42,.08);
`;
back.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
back.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  // The SPA replaces /content/courses with this document. Its referrer
  // may therefore be the intermediate route instead of the previous entry.
  const nav = window.navigation;
  const previousIndex = (nav?.currentEntry?.index ?? 0) - 1;
  const previousUrl = nav?.entries?.()[previousIndex]?.url || document.referrer;
  const previous = previousUrl && new URL(previousUrl, location.href);
  if (previous && previous.origin === location.origin && previous.pathname === '/discover' && history.length > 1) {
    history.back();
  } else {
    location.replace(back.href);
  }
});
document.body.append(back);
