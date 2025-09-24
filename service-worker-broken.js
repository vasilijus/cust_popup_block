// content.js - runs on every page. Removes elements matching selectors and blocks clicks/redirects.
(function() {
  const defaultSelectors = [
    ".annoying-popup",
    ".overlay",
    ".modal",
    ".popup",
    "[id^='popup']",
    "[class*='popup']",
    ".cookie-consent" // optional
  ];
  const defaultUrlFilters = [
    // e.g. "badsite.example", "tracker.example"
  ];

  function getDomain() {
    return location.hostname;
  }

  // Load config from storage (fallback to defaults)
  function loadConfig() {
    return new Promise((resolve) => {
      try {
        chrome.storage && chrome.storage.sync && chrome.storage.sync.get(
          ["selectors","urlFilters","exceptions"],
          (items) => {
            resolve({
              selectors: (items && items.selectors && items.selectors.length) ? items.selectors : defaultSelectors,
              urlFilters: (items && items.urlFilters && items.urlFilters.length) ? items.urlFilters : defaultUrlFilters,
              exceptions: (items && items.exceptions && items.exceptions.length) ? items.exceptions : []
            });
          }
        );
      } catch (e) {
        resolve({selectors: defaultSelectors, urlFilters: defaultUrlFilters, exceptions: []});
      }
    });
  }

  function matchesFilterUrl(href, urlFilters) {
    if (!href) return false;
    try {
      const u = new URL(href, location.origin);
      return urlFilters.some(f => {
        try {
          // allow simple substring match or domain-only match
          return u.hostname.includes(f) || u.href.includes(f);
        } catch(e){ return false; }
      });
    } catch(e){
      return false;
    }
  }

  function safeRemove(el) {
    try {
      // make inert before removing so it can't capture pointer
      el.style.pointerEvents = "none";
      el.style.visibility = "hidden";
      el.remove();
    } catch(e){}
  }

  function applyRules(selectors, urlFilters) {
    // remove existing matches
    selectors.forEach(sel => {
      try {
        document.querySelectorAll(sel).forEach(el => safeRemove(el));
      } catch(e) {}
    });

    // prevent clicks on matched elements (capture phase)
    document.addEventListener("click", (ev) => {
      try {
        for (let node = ev.target; node; node = node.parentElement) {
          if (node.matches) {
            for (const sel of selectors) {
              try {
                if (node.matches(sel)) {
                  ev.stopPropagation();
                  ev.preventDefault();
                  return;
                }
              } catch(e) {}
            }
          }
        }

        // also prevent navigations to blocked URLs if they match urlFilters
        let anchor = ev.target.closest && ev.target.closest("a[href]");
        if (anchor && anchor.href && matchesFilterUrl(anchor.href, urlFilters)) {
          ev.stopPropagation();
          ev.preventDefault();
          return;
        }
      } catch(e){}
    }, true);

    // intercept programmatic redirects via window.open or setting location from clickable popup areas:
    // override window.open to block openings to filtered URLs
    try {
      const origOpen = window.open;
      window.open = function(href, ...rest) {
        if (matchesFilterUrl(href, urlFilters)) {
          return null;
        }
        return origOpen.apply(this, [href, ...rest]);
      };
    } catch(e){}

    // also monitor link clicks that might be triggered by JS (navigation)
    document.addEventListener("mousedown", (ev) => {
      try {
        const anchor = ev.target.closest && ev.target.closest("a[href]");
        if (anchor && anchor.href && matchesFilterUrl(anchor.href, urlFilters)) {
          ev.preventDefault();
          ev.stopPropagation();
        }
      } catch(e){}
    }, true);
  }

  function observeMutations(selectors, urlFilters) {
    const observer = new MutationObserver((mutations) => {
      try {
        for (const m of mutations) {
          if (m.addedNodes && m.addedNodes.length) {
            m.addedNodes.forEach(node => {
              if (!(node instanceof Element)) return;
              try {
                selectors.forEach(sel => {
                  if (node.matches && node.matches(sel)) safeRemove(node);
                  // also remove descendants
                  node.querySelectorAll && node.querySelectorAll(sel).forEach(el => safeRemove(el));
                });
              } catch(e){}
            });
          }
        }
      } catch(e){}
    });
    observer.observe(document.documentElement || document.body, { childList: true, subtree: true });
    return observer;
  }

  // Main
  loadConfig().then(cfg => {
    const domain = getDomain();
    if (cfg.exceptions && cfg.exceptions.includes(domain)) {
      // Site is whitelisted — do nothing
      return;
    }
    try {
      // Run immediately and then watch for dynamically inserted popups
      applyRules(cfg.selectors, cfg.urlFilters);
      observeMutations(cfg.selectors, cfg.urlFilters);

      // Additional safety: after a short delay, try again because many popups appear after timers
      setTimeout(() => applyRules(cfg.selectors, cfg.urlFilters), 2000);
      setTimeout(() => applyRules(cfg.selectors, cfg.urlFilters), 5000);
    } catch (e) {}
  }).catch(()=>{});
})();
