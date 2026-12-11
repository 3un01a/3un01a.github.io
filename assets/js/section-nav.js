/*
Left-column section nav (pages with `section_nav` front matter).
Highlights the subsection currently being read: the last heading that has
scrolled past a line ~140px below the top of the viewport. Smooth scrolling comes from CSS.
*/
(function () {
  "use strict";
  function init() {
    const links = [...document.querySelectorAll(".section-nav a[href^='#']")];
    const targets = links.map(function (a) { return document.getElementById(a.getAttribute("href").slice(1)); });
    if (!links.length || targets.some(function (t) { return !t; })) return;

    let ticking = false;
    function update() {
      ticking = false;
      // a line just below the top edge (where a jumped-to heading lands), so
      // short sections like Courses still count as "current" when shown
      const line = Math.min(140, window.innerHeight * 0.3);
      let active = 0;
      targets.forEach(function (t, i) { if (t.getBoundingClientRect().top <= line) active = i; });
      // scrolled all the way to the bottom: the last section is the one in
      // view (only once actually scrolled — a page that fits on screen is
      // "at the bottom" from the start)
      const doc = document.documentElement;
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 2) active = targets.length - 1;
      links.forEach(function (a, i) {
        if (i === active) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
    }
    // clicking an item makes it current right away — needed when the page
    // can't scroll far enough to bring that section's heading up (short
    // pages / last sections); later scrolling takes over again
    links.forEach(function (a) {
      a.addEventListener("click", function () {
        links.forEach(function (l) {
          if (l === a) l.setAttribute("aria-current", "true");
          else l.removeAttribute("aria-current");
        });
        held = true;
      });
    });
    let held = false;
    window.addEventListener("scroll", function () {
      if (held) { held = false; return; } // ignore the jump the click itself causes
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener("resize", update);
    update();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
