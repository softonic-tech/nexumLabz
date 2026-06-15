/* Ascend Bio Labs — interactions */

/* ---------- seamless marquees (duplicate content for -50% loop) ---------- */
document.querySelectorAll("[data-clone]").forEach((m) => {
  const track = m.firstElementChild;
  if (track) m.appendChild(track.cloneNode(true));
});
document.querySelectorAll("[data-clone-children]").forEach((track) => {
  const items = [...track.children];
  items.forEach((el) => track.appendChild(el.cloneNode(true)));
});

/* ---------- FAQ accordion ---------- */
document.querySelectorAll(".faq__q").forEach((btn) => {
  btn.addEventListener("click", () => {
    const item = btn.closest(".faq__item");
    const ans = item.querySelector(".faq__a");
    const isOpen = item.classList.contains("open");

    // close siblings
    document.querySelectorAll(".faq__item.open").forEach((other) => {
      if (other !== item) {
        other.classList.remove("open");
        other.querySelector(".faq__a").style.maxHeight = null;
        other.querySelector(".faq__q").setAttribute("aria-expanded", "false");
      }
    });

    if (isOpen) {
      item.classList.remove("open");
      ans.style.maxHeight = null;
      btn.setAttribute("aria-expanded", "false");
    } else {
      item.classList.add("open");
      ans.style.maxHeight = ans.scrollHeight + "px";
      btn.setAttribute("aria-expanded", "true");
    }
  });
});

/* ---------- Best-sellers carousel ---------- */
(function () {
  const vp = document.querySelector("[data-carousel-vp]");
  const prev = document.querySelector("[data-carousel-prev]");
  const next = document.querySelector("[data-carousel-next]");
  if (!vp || !prev || !next) return;

  const step = () => {
    const card = vp.querySelector(".pcard");
    const gap = 18;
    return card ? card.offsetWidth + gap : 320;
  };
  const update = () => {
    const max = vp.scrollWidth - vp.clientWidth - 2;
    prev.disabled = vp.scrollLeft <= 2;
    next.disabled = vp.scrollLeft >= max;
  };
  prev.addEventListener("click", () => vp.scrollBy({ left: -step() * 1.5, behavior: "smooth" }));
  next.addEventListener("click", () => vp.scrollBy({ left: step() * 1.5, behavior: "smooth" }));
  vp.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  update();
})();

/* ---------- scroll reveal ---------- */
(function () {
  const els = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window) || !els.length) {
    els.forEach((e) => e.classList.add("in"));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      });
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
  );
  els.forEach((e) => io.observe(e));
})();

/* ---------- step progress on scroll ---------- */
(function () {
  const steps = document.querySelectorAll(".step");
  if (!steps.length) return;
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => { if (e.isIntersecting) e.target.classList.add("is-on"); });
    },
    { threshold: 0.6 }
  );
  steps.forEach((s) => io.observe(s));
})();
