/*
EN / JA language switch.

Any element with data-en / data-ja attributes has its text swapped to the
chosen language; buttons with data-set-lang switch it. The choice sets
<html lang> (so browsers and screen readers handle Japanese text properly)
and is remembered per visitor. Default: English.
*/
(function () {
  "use strict";
  const KEY = "lang";
  const LANGS = ["en", "ja"];

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function remember(lang) {
    try { localStorage.setItem(KEY, lang); } catch (e) { /* private mode etc. */ }
  }

  function apply(lang) {
    if (LANGS.indexOf(lang) < 0) lang = "en";
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-en][data-ja]").forEach(function (el) {
      el.textContent = el.getAttribute("data-" + lang);
    });
    document.querySelectorAll("[data-set-lang]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-set-lang") === lang));
    });
    // label widths changed — let layout-dependent bits (nav indicator) re-measure
    document.dispatchEvent(new CustomEvent("langchange", { detail: { lang: lang } }));
  }

  function init() {
    apply(stored() || "en");
    document.addEventListener("click", function (e) {
      const b = e.target.closest && e.target.closest("[data-set-lang]");
      if (!b) return;
      const lang = b.getAttribute("data-set-lang");
      remember(lang);
      apply(lang);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
