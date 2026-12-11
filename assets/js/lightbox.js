/*
Pop-up viewer for portfolio pieces ([data-lightbox] in the photo grid).
  data-image  → shows the image, fitted to the screen
  data-video  → plays the video: YouTube / Vimeo URLs embed their player,
                .mp4/.webm/.mov files play in a <video>
  neither     → (placeholder frame) shows a large copy of the frame
Closes with the thin ✕, Esc, or a click on the backdrop; closing removes the
player so video stops. Focus moves into the dialog and back to the piece.
*/
(function () {
  "use strict";

  function embedUrl(url) {
    let m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
    if (m) return "https://www.youtube-nocookie.com/embed/" + m[1] + "?autoplay=1&rel=0";
    m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (m) return "https://player.vimeo.com/video/" + m[1] + "?autoplay=1";
    return null;
  }

  function init() {
    const triggers = [...document.querySelectorAll("[data-lightbox]")];
    if (!triggers.length) return;

    const box = document.createElement("div");
    box.className = "lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.hidden = true;
    box.innerHTML =
      '<button type="button" class="lightbox__close" aria-label="Close">' +
        '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">' +
          '<path d="M4 4 L20 20 M20 4 L4 20" fill="none" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke"/>' +
        "</svg>" +
      "</button>" +
      '<figure class="lightbox__figure">' +
        '<div class="lightbox__stage"></div>' +
        '<figcaption class="lightbox__caption"></figcaption>' +
      "</figure>";
    document.body.appendChild(box);

    const stage = box.querySelector(".lightbox__stage");
    const caption = box.querySelector(".lightbox__caption");
    const closeBtn = box.querySelector(".lightbox__close");
    let opener = null;

    function open(trigger) {
      opener = trigger;
      const title = (trigger.querySelector(".photo-grid__title") || {}).textContent || "";
      const video = trigger.getAttribute("data-video");
      const image = trigger.getAttribute("data-image");
      stage.innerHTML = "";
      stage.className = "lightbox__stage";

      if (video) {
        stage.classList.add("lightbox__stage--video");
        const src = embedUrl(video);
        if (src) {
          const f = document.createElement("iframe");
          f.src = src;
          f.title = title || "Video";
          f.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media";
          f.allowFullscreen = true;
          stage.appendChild(f);
        } else {
          const v = document.createElement("video");
          const poster = trigger.getAttribute("data-poster");
          if (poster) v.poster = poster;   // shows instantly while the video loads
          v.src = video;
          v.controls = true;
          v.autoplay = true;
          v.playsInline = true;
          stage.appendChild(v);
        }
      } else if (image) {
        const img = document.createElement("img");
        img.src = image;
        img.alt = (trigger.querySelector("img") || {}).alt || title;
        stage.appendChild(img);
      } else {
        // placeholder: a large copy of the frame itself, wrapped in its
        // grid's classes so it keeps that section's palette
        stage.classList.add("lightbox__stage--video");
        const copy = trigger.cloneNode(true);
        copy.removeAttribute("data-lightbox");
        copy.setAttribute("tabindex", "-1");
        copy.setAttribute("aria-hidden", "true");
        copy.classList.add("lightbox__placeholder");
        const grid = trigger.closest(".photo-grid");
        const wrap = document.createElement("div");
        wrap.className = grid ? grid.className : "photo-grid";
        wrap.appendChild(copy);
        stage.appendChild(wrap);
      }

      caption.textContent = title;
      box.setAttribute("aria-label", title || "Viewer");
      box.hidden = false;
      document.documentElement.classList.add("lightbox-open");
      requestAnimationFrame(function () { box.classList.add("is-open"); });
      closeBtn.focus();
    }

    function close() {
      if (box.hidden) return;
      box.classList.remove("is-open");
      document.documentElement.classList.remove("lightbox-open");
      stage.innerHTML = ""; // stops any playing video
      box.hidden = true;
      if (opener) opener.focus();
    }

    triggers.forEach(function (t) {
      t.addEventListener("click", function (e) {
        e.preventDefault();
        open(t);
      });
    });
    closeBtn.addEventListener("click", close);
    box.addEventListener("click", function (e) {
      // backdrop (anything outside the media itself)
      if (!e.target.closest(".lightbox__stage > *") && !e.target.closest(".lightbox__close")) close();
    });
    document.addEventListener("keydown", function (e) {
      if (box.hidden) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "Tab") {
        // keep focus inside the dialog (close button + any player)
        const f = [...box.querySelectorAll("button, iframe, video[controls]")];
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
