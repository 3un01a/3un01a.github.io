/*
Top-nav sliding underline. One bar (.top-nav__indicator) rests under the
current page's link and slides to whichever link is hovered or focused,
then back to the current page when the pointer/focus leaves the links.
Re-measures on resize, webfont load and EN/JA switch (label widths change).
Without JS, the per-link CSS underlines are used instead.
*/
(function () {
  "use strict";

  function init() {
    const nav = document.querySelector(".top-nav");
    const bar = nav && nav.querySelector(".top-nav__indicator");
    if (!nav || !bar) return;
    const links = [...nav.querySelectorAll(":scope > a")];
    if (!links.length) return;
    nav.classList.add("top-nav--slide");

    const current = function () { return nav.querySelector(':scope > a[aria-current="page"]'); };
    let target = null; // link the bar is currently on

    function place(link, animate) {
      target = link;
      if (!link) { bar.classList.remove("is-on"); return; }
      if (!animate) bar.classList.add("no-anim");
      // underline sits on the link's bottom edge (inside its padding box)
      const x = link.offsetLeft, y = link.offsetTop + link.offsetHeight - 1;
      bar.style.width = link.offsetWidth + "px";
      bar.style.transform = "translate(" + x + "px, " + y + "px)";
      bar.classList.add("is-on");
      if (!animate) {
        bar.getBoundingClientRect(); // flush, so the next move animates
        bar.classList.remove("no-anim");
      }
    }

    function remeasure() { place(target || current(), false); }

    links.forEach(function (a) {
      a.addEventListener("mouseenter", function () { place(a, true); });
      a.addEventListener("focus", function () { place(a, true); });
    });
    // leaving the links (pointer out of the nav, or focus moving elsewhere)
    nav.addEventListener("mouseleave", function () { place(current(), true); });
    nav.addEventListener("focusout", function (e) {
      if (!links.includes(e.relatedTarget)) place(current(), true);
    });

    place(current(), false);
    window.addEventListener("resize", remeasure);
    document.addEventListener("langchange", function () { requestAnimationFrame(remeasure); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(remeasure);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
