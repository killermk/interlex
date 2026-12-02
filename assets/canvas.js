(function () {
  function fit(frame) {
    const viewport = frame.querySelector(".frame__viewport");
    const screen = frame.querySelector(".screen");
    if (!viewport || !screen) return;

    const w = Number(frame.dataset.frameW || screen.offsetWidth || 1440);
    const h = Number(frame.dataset.frameH || screen.offsetHeight || 900);
    frame.style.setProperty("--frame-ratio", String(w / h));

    const available = viewport.clientWidth;
    const scale = Math.min(1, available / w);
    frame.style.setProperty("--frame-scale", String(scale));
    viewport.style.aspectRatio = `${w} / ${h}`;
  }

  function fitAll() {
    document.querySelectorAll(".frame").forEach(fit);
  }

  function boardLabel(board) {
    const eyebrow = board.querySelector(".eyebrow");
    const text = eyebrow ? eyebrow.textContent.trim() : "";
    return text.replace(/^\s*\d+\s*[·—–/:-]\s*/, "").trim() || "Tela";
  }

  function tabLabel(frame, board, pageHasDesktop) {
    const framesInBoard = board.querySelectorAll(".frame");
    if (framesInBoard.length === 1) return boardLabel(board);

    const bar = frame.querySelector(".frame__bar b");
    let label = bar ? bar.textContent.trim() : "";
    if (label.includes("·")) label = label.split("·").pop().trim();
    if (!label) label = boardLabel(board);
    label = label.charAt(0).toUpperCase() + label.slice(1);
    if (frame.classList.contains("frame--phone") && pageHasDesktop) {
      label += " · mobile";
    }
    return label;
  }

  let previewOpen = null;
  let goToPanel = null;
  let goToBoard = null;
  let locateScreen = null;
  let activateFrame = null;
  let motionApi = null;

  function pageNumber() {
    const head = document.querySelector(".front-head__index");
    const match = head && head.textContent.match(/\d+/);
    if (match) return match[0].padStart(2, "0");
    const fromUrl = window.location.pathname.match(/(\d{2})-[^/]+\.html$/);
    return fromUrl ? fromUrl[1] : "00";
  }

  function collectPreviewItems(pageNo) {
    const main = document.querySelector(".review-main");
    if (!main) return [];

    const frames = Array.from(main.querySelectorAll(".board .frame"))
      .filter((frame) => frame.querySelector(".screen, .phone"));
    const pageHasDesktop = frames.some((frame) => !frame.classList.contains("frame--phone"));
    const seen = new Set();

    return frames.map((frame, index) => {
      const board = frame.closest(".board");
      const screen = frame.querySelector(".screen, .phone");
      let label = tabLabel(frame, board, pageHasDesktop);
      if (seen.has(label)) label = `${label} · ${pageNo}.${index + 1}`;
      seen.add(label);
      return {
        frame,
        board,
        screen,
        label,
        indexLabel: `${pageNo}.${index + 1}`,
      };
    });
  }

  function openPreview(frame, trigger) {
    if (previewOpen) return;

    const pageNo = pageNumber();
    const items = collectPreviewItems(pageNo);
    let currentIndex = items.findIndex((item) => item.frame === frame);
    if (currentIndex < 0) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pad = (value) => String(value).padStart(2, "0");

    const dialog = document.createElement("dialog");
    dialog.className = "preview";
    dialog.setAttribute("aria-labelledby", "preview-title");

    const bar = document.createElement("div");
    bar.className = "preview__bar";
    bar.innerHTML = `
      <div class="preview__meta" aria-live="polite" aria-atomic="true">
        <span class="preview__kicker"><span class="preview__kicker-prefix">Prévia · </span><span data-preview-count></span></span>
        <b class="preview__title" id="preview-title"></b>
      </div>
      <div class="preview__actions">
        <span class="preview__scale" data-preview-scale></span>
        <button type="button" class="preview__btn" data-preview-fit hidden>Ver 100%</button>
        <button type="button" class="preview__btn" data-preview-close>Fechar <svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-x"/></svg></button>
      </div>`;

    const nav = document.createElement("div");
    nav.className = "preview__nav";

    const prevButton = document.createElement("button");
    prevButton.type = "button";
    prevButton.className = "preview__step";
    prevButton.setAttribute("aria-label", "Tela anterior");
    prevButton.innerHTML = '<svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-chevron-left"/></svg>';

    const tablist = document.createElement("div");
    tablist.className = "preview__tabs";
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Telas desta frente");

    const nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.className = "preview__step";
    nextButton.setAttribute("aria-label", "Próxima tela");
    nextButton.innerHTML = '<svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-chevron-right"/></svg>';

    nav.append(prevButton, tablist, nextButton);

    const stage = document.createElement("div");
    stage.className = "preview__stage";
    stage.id = "preview-panel";
    stage.setAttribute("role", "tabpanel");
    stage.tabIndex = -1;

    const canvas = document.createElement("div");
    canvas.className = "preview__canvas";
    stage.append(canvas);
    dialog.append(bar, nav, stage);
    document.body.append(dialog);

    const titleEl = bar.querySelector("#preview-title");
    const countEl = bar.querySelector("[data-preview-count]");
    const scaleLabel = bar.querySelector("[data-preview-scale]");
    const fitButton = bar.querySelector("[data-preview-fit]");
    const closeButton = bar.querySelector("[data-preview-close]");

    items.forEach((item, index) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "preview__tab";
      tab.id = `preview-tab-${pageNo}-${index + 1}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", "preview-panel");
      tab.setAttribute("aria-selected", index === currentIndex ? "true" : "false");
      tab.tabIndex = index === currentIndex ? 0 : -1;

      const idx = document.createElement("span");
      idx.className = "preview__tab-idx";
      idx.textContent = item.indexLabel;
      const label = document.createElement("span");
      label.className = "preview__tab-label";
      label.textContent = item.label;
      tab.append(idx, label);

      item.tab = tab;
      tablist.append(tab);
    });

    const previousOverflow = document.documentElement.style.overflow;
    let current = null;
    let currentW = 0;
    let currentH = 0;
    let fitMode = true;

    document.documentElement.style.overflow = "hidden";

    function applyScale() {
      if (!current) return;
      const available = stage.clientWidth;
      const fitScale = Math.min(1, available / currentW);
      const scale = fitMode ? fitScale : 1;
      canvas.style.width = `${currentW * scale}px`;
      canvas.style.height = `${currentH * scale}px`;
      current.screen.style.transform = `scale(${scale})`;
      scaleLabel.textContent = `${Math.round(scale * 100)}%`;
      fitButton.hidden = fitScale >= 0.999;
      fitButton.textContent = fitMode ? "Ver 100%" : "Ajustar";
    }

    function updateNav() {
      const item = items[currentIndex];
      if (!item) return;
      titleEl.textContent = item.label;
      countEl.textContent = `tela ${pad(currentIndex + 1)} de ${pad(items.length)}`;
      items.forEach((entry, index) => {
        const selected = index === currentIndex;
        entry.tab.setAttribute("aria-selected", selected ? "true" : "false");
        entry.tab.tabIndex = selected ? 0 : -1;
      });
      stage.setAttribute("aria-labelledby", item.tab.id);
      prevButton.setAttribute("aria-disabled", currentIndex === 0 ? "true" : "false");
      nextButton.setAttribute("aria-disabled", currentIndex === items.length - 1 ? "true" : "false");

      const listRect = tablist.getBoundingClientRect();
      const tabRect = item.tab.getBoundingClientRect();
      if (tabRect.left < listRect.left + 4 || tabRect.right > listRect.right - 4) {
        tablist.scrollTo({
          left: item.tab.offsetLeft - 12,
          behavior: reduced.matches ? "auto" : "smooth",
        });
      }
    }

    function releaseScreen() {
      if (!current) return;
      const { screen, source, next, style } = current;
      if (source) {
        if (next && next.parentNode === source) source.insertBefore(screen, next);
        else source.appendChild(screen);
      }
      if (style === null || style === "") {
        screen.removeAttribute("style");
      } else {
        screen.setAttribute("style", style);
      }
      current = null;
    }

    function attachScreen(index) {
      const item = items[index];
      if (!item) return;

      releaseScreen();

      const screen = item.screen;
      const source = screen.parentElement;
      const next = screen.nextSibling;
      const style = screen.getAttribute("style");
      const w = Number(item.frame.dataset.frameW || screen.offsetWidth || 1440);
      const h = Number(item.frame.dataset.frameH || screen.offsetHeight || 900);

      current = { screen, source, next, style };
      currentW = w;
      currentH = h;
      currentIndex = index;
      fitMode = true;

      canvas.replaceChildren(screen);
      screen.style.position = "absolute";
      screen.style.top = "0";
      screen.style.left = "0";
      screen.style.width = `${w}px`;
      screen.style.height = `${h}px`;
      screen.style.transformOrigin = "top left";

      applyScale();
      stage.scrollTo({ top: 0, left: 0 });
      updateNav();
    }

    function showIndex(index, options = {}) {
      const item = items[index];
      if (!item) return false;
      if (index === currentIndex) return true;
      if (activateFrame) activateFrame(item.frame, { motion: false });
      attachScreen(index);
      if (options.focusStage) stage.focus({ preventScroll: true });
      return true;
    }

    function showTarget(located, options = {}) {
      if (!located) return false;
      const index = items.findIndex((item) => item.frame === located.frame);
      return index >= 0 ? showIndex(index, options) : false;
    }

    function onResize() {
      applyScale();
    }

    function onClose() {
      window.removeEventListener("resize", onResize);
      const activeItem = items[currentIndex];
      releaseScreen();
      if (activeItem) fit(activeItem.frame);
      document.documentElement.style.overflow = previousOverflow;
      dialog.remove();
      previewOpen = null;

      const triggerVisible = trigger
        && document.contains(trigger)
        && trigger.getClientRects().length > 0;
      const focusTarget = triggerVisible
        ? trigger
        : document.querySelector('.board-tabs__tab[aria-selected="true"]');
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    }

    dialog.addEventListener("close", onClose);
    closeButton.addEventListener("click", () => dialog.close());
    fitButton.addEventListener("click", () => {
      fitMode = !fitMode;
      applyScale();
      stage.scrollTo({ top: 0, left: 0 });
    });

    function move(delta) {
      showIndex(currentIndex + delta);
    }

    prevButton.addEventListener("click", () => {
      if (prevButton.getAttribute("aria-disabled") === "true") return;
      move(-1);
    });
    nextButton.addEventListener("click", () => {
      if (nextButton.getAttribute("aria-disabled") === "true") return;
      move(1);
    });

    tablist.addEventListener("click", (event) => {
      const tab = event.target.closest(".preview__tab");
      if (!tab || !tablist.contains(tab)) return;
      const index = items.findIndex((item) => item.tab === tab);
      if (index >= 0) showIndex(index);
    });

    tablist.addEventListener("keydown", (event) => {
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(event.key)) return;
      let index = items.findIndex((item) => item.tab === document.activeElement);
      if (index < 0) index = currentIndex;
      let next = index;
      if (event.key === "ArrowRight") next = (index + 1) % items.length;
      if (event.key === "ArrowLeft") next = (index - 1 + items.length) % items.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = items.length - 1;
      event.preventDefault();
      showIndex(next);
      items[next].tab.focus();
    });

    window.addEventListener("resize", onResize);

    previewOpen = {
      dialog,
      show: showTarget,
      close: () => dialog.close(),
    };
    dialog.showModal();
    if (motionApi) motionApi.stopAll();
    attachScreen(currentIndex);
    closeButton.focus();
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-zoom]");
    if (!button) return;

    const board = button.closest(".board");
    const frames = board
      ? Array.from(board.querySelectorAll(".frame:not([hidden])"))
      : [button.closest(".frame")].filter(Boolean);
    const frame = frames.find((item) => item.querySelector(".screen, .phone"));
    if (frame) openPreview(frame, button);
  });

  function initMotion() {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return null;

    const plans = new WeakMap();
    const svgRuns = new WeakMap();
    let enabled = true;

    function set(el, kind, delay) {
      if (!el || el.nodeType !== 1 || el.hasAttribute("data-motion")) return;
      el.setAttribute("data-motion", kind);
      if (delay) el.style.setProperty("--motion-delay", `${Math.round(delay)}ms`);
    }

    function stagger(list, kind, start, step, max) {
      const items = Array.from(list || []).slice(0, max || 8);
      items.forEach((el, index) => set(el, kind, start + index * step));
      return start + items.length * step;
    }

    function kids(el) {
      return el ? Array.from(el.children) : [];
    }

    function planSite(screen) {
      const top = screen.querySelector(".site-topline");
      const head = screen.querySelector(".site-head, .m-site__head");
      const hero = screen.querySelector(".site-hero");
      set(top, "fade", 0);
      set(head, "rise", 30);

      if (hero) {
        const copy = hero.querySelector(".site-hero__copy");
        kids(copy).forEach((el, index) => set(el, "rise", 90 + index * 55));
        set(hero.querySelector(".site-hero__media"), "image", 250);
        set(hero.querySelector(".site-hero__caption"), "fade", 430);
      }

      const skip = new Set([top, head, hero].filter(Boolean));
      let delay = hero ? 360 : 90;

      kids(screen).forEach((group) => {
        if (skip.has(group)) return;
        if (group.matches(".m-tabbar, .m-bottom-bar, .m-fixed-cta, .site-footer")) {
          set(group, "fade", Math.min(delay, 720));
          return;
        }
        if (group.matches(".site-location")) {
          set(group.querySelector(".site-location__map"), "image", delay);
          set(group.querySelector(".site-location__stamp"), "fade", delay + 120);
          set(group.querySelector(".site-location__card"), "rise", delay + 90);
          delay += 130;
          return;
        }
        if (group.matches(".detail-gallery, .m-detail__hero, .contact-map")) {
          set(group, "image", delay);
          delay += 70;
          return;
        }

        const cards = group.querySelectorAll(".property-card, .result-card, .launch-card, .about-stat, .about-person, .contact-card, .m-card, .m-fav-card");
        if (cards.length >= 2) {
          const heading = group.querySelector(".site-section-head, .listing-head, h2");
          set(heading, "fade", delay);
          stagger(cards, "rise", delay + 40, 45, 7);
          delay += 60 + Math.min(cards.length, 7) * 45;
          return;
        }

        set(group, "rise", delay);
        delay = Math.min(delay + 60, 900);
      });

      screen.querySelectorAll(".launch-progress span").forEach((el, index) => {
        set(el, "grow-x", 300 + index * 60);
      });
    }

    function planApp(screen) {
      set(screen.querySelector(".app__rail"), "fade", 0);
      set(screen.querySelector(".app__topbar"), "fade", 40);

      const content = screen.querySelector(".app__content");
      if (!content) return;

      set(content.querySelector(".page-head"), "rise", 90);

      Array.from(content.querySelectorAll(".metric")).slice(0, 8).forEach((metric, index) => {
        const delay = 150 + index * 55;
        set(metric, "rise", delay);
        set(metric.querySelector(".metric__bar"), "meter", delay + 140);
      });

      set(content.querySelector(".property-summary, .pipeline-bar, .crm-tabs, .page-tabs"), "fade", 190);

      const panels = Array.from(content.querySelectorAll(".panel"))
        .filter((panel) => !panel.parentElement.closest(".panel"));
      stagger(panels, "rise", 235, 60, 8);

      stagger(content.querySelectorAll(".kcol"), "rise", 260, 55, 6);
      stagger(content.querySelectorAll(".palert"), "fade", 320, 30, 6);

      screen.querySelectorAll(".metric__bar").forEach((bar, index) => {
        if (!bar.hasAttribute("data-motion")) set(bar, "meter", 400 + Math.min(index, 6) * 30);
      });
      screen.querySelectorAll(".delinq-bar").forEach((bar, index) => {
        set(bar, "meter", 380 + Math.min(index, 6) * 30);
      });
      screen.querySelectorAll(".funnel__track > i, .source__track > i, .budget__bar > i").forEach((bar, index) => {
        set(bar, "grow-x", 280 + Math.min(index, 10) * 22);
      });
      screen.querySelectorAll(".chart__bar").forEach((bar, index) => {
        set(bar, "grow-y", 250 + Math.min(index, 12) * 20);
      });
    }

    function planPortal(screen) {
      set(screen.querySelector(".pt__header"), "fade", 0);
      set(screen.querySelector(".pt__subbar"), "fade", 30);

      const wrap = screen.querySelector(".pt__wrap");
      if (!wrap) return;

      const statement = wrap.querySelector(".pt-statement-head");
      if (statement) {
        kids(statement).forEach((el, index) => set(el, "rise", 80 + index * 55));
      } else {
        set(wrap.querySelector(".pt__hero"), "rise", 85);
      }

      stagger(wrap.querySelectorAll(".pt-metric"), "rise", 150, 50, 6);

      const blocks = Array.from(wrap.querySelectorAll(".pt-feature, .pt-card, .pt-property, .pt-doc, .pt-request, .pt-pay, .pt-summary, .pt-retention, .pt-note, .pt-timeline, .pt-steps"))
        .filter((el) => !el.closest("[data-motion]") && !el.querySelector("[data-motion]"));
      stagger(blocks, "rise", 230, 55, 10);

      screen.querySelectorAll(".pt__wrap .metric__bar").forEach((bar, index) => {
        set(bar, "meter", 300 + Math.min(index, 6) * 30);
      });

      set(screen.querySelector(".pt__footer"), "fade", 520);
    }

    function planPhone(screen) {
      set(screen.querySelector(".statusbar"), "fade", 0);
      set(screen.querySelector(".appbar, .m-site__head"), "rise", 30);

      const body = screen.querySelector(".phone__body");
      if (body) {
        kids(body).slice(0, 9).forEach((el, index) => set(el, "rise-sm", 80 + index * 55));
      }

      screen.querySelectorAll(".m-tabbar, .m-bottom-bar, .m-fixed-cta").forEach((el) => {
        set(el, "fade", 520);
      });
    }

    function planPlate(screen) {
      set(screen.querySelector(".plate__top"), "fade", 0);
      set(screen.querySelector(".plate__nav"), "fade", 60);

      const main = screen.querySelector(".plate__main");
      if (!main) return;

      stagger([
        main.querySelector(".plate__eyebrow"),
        main.querySelector(".plate__title"),
        main.querySelector(".plate__lede"),
      ], "rise", 85, 55, 3);

      let sequence = 200;
      [".layer", ".enforce__step", ".lgpd__step", ".audit__case", ".pkg", ".phase", ".lifecycle__row"].forEach((selector) => {
        const list = main.querySelectorAll(selector);
        if (!list.length) return;
        stagger(list, "rise", sequence, 55, 8);
        sequence = Math.min(sequence + 55 + Math.min(list.length, 8) * 55, 620);
      });

      const blocks = Array.from(main.querySelectorAll(".matrix-wrap, .er-wrap, .contract, .audit, .pkg-matrix, .layer-legend, .layer-caption, .er-note, .pkg-note"))
        .filter((el) => !el.closest("[data-motion]") && !el.querySelector("[data-motion]"));
      stagger(blocks, "rise", 300, 55, 8);

      const er = screen.querySelector('svg[aria-labelledby="er-title"]');
      if (er) {
        Array.from(er.querySelectorAll(":scope > g")).slice(2).forEach((group, index) => {
          set(group, "entity", 420 + index * 40);
        });
      }

      set(screen.querySelector(".plate__foot"), "fade", 620);
    }

    function planFallback(screen) {
      kids(screen).slice(0, 8).forEach((el, index) => {
        set(el, "rise", 60 + index * 60);
      });
    }

    function decorate(screen) {
      if (plans.has(screen)) return;
      let plan = planFallback;
      if (screen.classList.contains("site") || screen.classList.contains("m-site")) plan = planSite;
      else if (screen.classList.contains("app")) plan = planApp;
      else if (screen.classList.contains("pt")) plan = planPortal;
      else if (screen.classList.contains("plate")) plan = planPlate;
      else if (screen.classList.contains("phone")) plan = planPhone;
      plans.set(screen, plan);
      screen.classList.add("motion-scope");
      plan(screen);
    }

    function cancelSvg(screen) {
      const runs = svgRuns.get(screen);
      if (!runs) return;
      runs.forEach((animation) => {
        try {
          animation.cancel();
        } catch (error) {
          /* animação já encerrada */
        }
      });
      svgRuns.delete(screen);
    }

    function drawLine(line, delay, duration, runs) {
      if (!line || typeof line.animate !== "function") return;
      let length = 0;
      try {
        length = line.getTotalLength();
      } catch (error) {
        return;
      }
      if (!length) return;
      line.style.strokeDasharray = `${length}`;
      runs.push(line.animate(
        [{ strokeDashoffset: length }, { strokeDashoffset: 0 }],
        {
          duration: duration || 700,
          delay,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "both",
        }
      ));
    }

    function runSvg(screen) {
      if (!enabled) return;
      const runs = [];

      const cash = screen.querySelector(".cashflow svg");
      if (cash) {
        drawLine(cash.querySelector('path[stroke="#1d4a3b"]'), 420, 900, runs);

        const area = cash.querySelector('path[fill="#dfe8e1"]');
        if (area) {
          runs.push(area.animate(
            [{ opacity: 0 }, { opacity: 0.55 }],
            { duration: 600, delay: 820, fill: "both" }
          ));
        }

        const dashed = cash.querySelector('path[stroke="#7f5d26"]');
        if (dashed) {
          runs.push(dashed.animate(
            [{ opacity: 0 }, { opacity: 1 }],
            { duration: 450, delay: 900, fill: "both" }
          ));
        }

        cash.querySelectorAll("circle").forEach((dot, index) => {
          runs.push(dot.animate(
            [{ opacity: 0 }, { opacity: 1 }],
            { duration: 220, delay: 960 + index * 25, fill: "both" }
          ));
        });
      }

      const er = screen.querySelector('svg[aria-labelledby="er-title"]');
      if (er) {
        er.querySelectorAll(":scope > g:first-of-type line").forEach((line, index) => {
          drawLine(line, 460 + index * 60, 360, runs);
        });
      }

      if (runs.length) svgRuns.set(screen, runs);
    }

    function play(frame) {
      if (!enabled || !frame) return;
      const screen = frame.querySelector(".screen, .phone");
      if (!screen) return;

      document.querySelectorAll(".motion-scope.is-playing").forEach((other) => {
        if (other === screen) return;
        other.classList.remove("is-playing");
        cancelSvg(other);
      });

      decorate(screen);
      screen.classList.remove("is-playing");
      cancelSvg(screen);
      void screen.offsetWidth;
      screen.classList.add("is-playing");
      runSvg(screen);
    }

    function playAll() {
      if (!enabled) return;

      document.querySelectorAll(".motion-scope").forEach((screen) => {
        screen.classList.remove("is-playing");
        cancelSvg(screen);
      });

      const frames = Array.from(document.querySelectorAll(".frame")).filter((frame) => !frame.hidden);
      frames.forEach((frame) => frame.classList.remove("motion-frame-in"));
      void document.body.offsetWidth;
      frames.forEach((frame, index) => {
        frame.style.setProperty("--frame-enter-delay", `${Math.min(index, 9) * 30}ms`);
        frame.classList.add("motion-frame-in");
      });
    }

    function stopAll() {
      document.querySelectorAll(".motion-scope.is-playing").forEach((screen) => {
        screen.classList.remove("is-playing");
        cancelSvg(screen);
      });
    }

    let revealObserver = null;

    function initScrollReveal() {
      const cover = document.querySelector(".cover");
      if (!cover) return;

      const revealNow = (el, delay) => {
        if (!el) return;
        el.setAttribute("data-reveal", "");
        el.style.setProperty("--reveal-delay", `${delay}ms`);
        el.classList.add("is-revealed");
      };

      revealNow(document.querySelector(".cover__top"), 0);
      revealNow(document.querySelector(".cover__main"), 80);
      const image = document.querySelector(".cover__visual img");
      if (image) {
        image.setAttribute("data-reveal", "image");
        image.style.setProperty("--reveal-delay", "140ms");
        image.classList.add("is-revealed");
      }
      revealNow(document.querySelector(".cover__caption"), 220);

      const targets = [];
      document.querySelectorAll(".section-head, .front-row, .system > div, .principle, .approval > div, .accept__top, .accept__item, .review-footer").forEach((el) => {
        el.setAttribute("data-reveal", "");
        if (el.matches(".front-row")) {
          const index = Array.from(el.parentElement.children).indexOf(el);
          el.style.setProperty("--reveal-delay", `${Math.min(index, 6) * 45}ms`);
        }
        targets.push(el);
      });

      const observer = "IntersectionObserver" in window
        ? new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add("is-revealed");
            observer.unobserve(entry.target);
          });
        }, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 })
        : null;
      revealObserver = observer;

      targets.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (!observer || rect.top < window.innerHeight * 0.94) {
          el.classList.add("is-revealed");
          return;
        }
        el.classList.add("reveal-pending");
        observer.observe(el);
      });
    }

    function disableMotion() {
      document.querySelectorAll(".motion-scope.is-playing").forEach((screen) => {
        screen.classList.remove("is-playing");
        cancelSvg(screen);
      });
      document.querySelectorAll(".motion-frame-in").forEach((frame) => {
        frame.classList.remove("motion-frame-in");
      });
      document.querySelectorAll(".reveal-pending").forEach((el) => {
        el.classList.remove("reveal-pending");
        el.classList.add("is-revealed");
      });
      document.querySelectorAll("[data-reveal]").forEach((el) => {
        el.classList.add("is-revealed");
      });
      if (revealObserver) revealObserver.disconnect();
    }

    if (reduced.addEventListener) {
      reduced.addEventListener("change", (event) => {
        if (event.matches) {
          enabled = false;
          disableMotion();
        } else {
          enabled = true;
        }
      });
    }

    initScrollReveal();

    return { play, playAll, stopAll };
  }

  function initTabs() {
    const main = document.querySelector(".review-main");
    if (!main) return;

    const boards = Array.from(main.querySelectorAll(".board"));
    const frames = boards.flatMap((board) => Array.from(board.querySelectorAll(".frame")));
    if (frames.length < 2) return;

    const pageNo = pageNumber();
    const pageHasDesktop = frames.some((frame) => !frame.classList.contains("frame--phone"));
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const items = frames.map((frame, index) => {
      const board = frame.closest(".board");
      const boardId = board.id
        || board.getAttribute("aria-labelledby")
        || board.querySelector("[id]")?.id
        || "";
      const panelId = `tela-${pageNo}-${index + 1}`;
      const tabId = `aba-${pageNo}-${index + 1}`;
      frame.id = panelId;
      frame.setAttribute("role", "tabpanel");
      frame.setAttribute("aria-labelledby", tabId);
      frame.setAttribute("tabindex", "0");
      return {
        frame,
        board,
        boardId,
        panelId,
        tabId,
        indexLabel: `${pageNo}.${index + 1}`,
        label: tabLabel(frame, board, pageHasDesktop),
      };
    });

    const seen = new Set();
    items.forEach((item) => {
      if (seen.has(item.label)) item.label = `${item.label} · ${item.indexLabel}`;
      seen.add(item.label);
    });

    const panelsByBoard = new Map();
    items.forEach((item) => {
      const id = item.boardId;
      if (!id) return;
      if (!panelsByBoard.has(id)) panelsByBoard.set(id, []);
      panelsByBoard.get(id).push(item.panelId);
    });

    const bar = document.createElement("div");
    bar.className = "board-tabs";

    const meta = document.createElement("div");
    meta.className = "board-tabs__meta";
    meta.innerHTML = `<span class="board-tabs__kicker">Telas</span><span class="board-tabs__count">${String(items.length).padStart(2, "0")}</span>`;

    const tablist = document.createElement("div");
    tablist.className = "board-tabs__list";
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Telas desta frente");

    items.forEach((item) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "board-tabs__tab";
      tab.id = item.tabId;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", item.panelId);
      tab.setAttribute("aria-selected", "false");
      tab.tabIndex = -1;

      const idx = document.createElement("span");
      idx.className = "board-tabs__idx";
      idx.textContent = item.indexLabel;
      const label = document.createElement("span");
      label.className = "board-tabs__label";
      label.textContent = item.label;
      tab.append(idx, label);

      tablist.append(tab);
      item.tab = tab;
    });

    const all = document.createElement("button");
    all.type = "button";
    all.className = "board-tabs__all";
    all.setAttribute("aria-pressed", "false");
    all.setAttribute("aria-label", "Ver todas as telas");
    all.innerHTML = '<svg class="icon icon--sm" aria-hidden="true" focusable="false"><use href="#i-grid"/></svg><span>Todas</span>';

    bar.append(meta, tablist, all);
    boards[0].parentNode.insertBefore(bar, boards[0]);

    let current = 0;
    let allMode = false;

    function setHash(value) {
      if (window.location.hash === value) return;
      try {
        window.history.replaceState(null, "", value);
      } catch (error) {
        /* file:// pode bloquear a troca de hash em alguns navegadores */
      }
    }

    function updateTabs() {
      items.forEach((item, index) => {
        const selected = index === current;
        item.tab.setAttribute("aria-selected", selected ? "true" : "false");
        item.tab.tabIndex = selected ? 0 : -1;
      });
    }

    function setPanelState() {
      const active = items[current];
      boards.forEach((board) => {
        board.hidden = board !== active.board;
      });
      items.forEach((item) => {
        item.frame.hidden = item.board !== active.board || item.frame !== active.frame;
      });
      document.querySelectorAll(".frames").forEach((el) => el.classList.remove("is-filtered"));
      if (active.frame.parentElement.classList.contains("frames")) {
        active.frame.parentElement.classList.add("is-filtered");
      }
      const viewport = active.frame.querySelector(".frame__viewport");
      if (viewport) viewport.scrollTo({ top: 0, left: 0 });
      window.requestAnimationFrame(() => fit(active.frame));
    }

    function scrollToActiveBoard() {
      const active = items[current];
      const top = active.board.getBoundingClientRect().top + window.scrollY - 116;
      if (window.scrollY > top + 4) {
        window.scrollTo({ top, behavior: prefersReduced ? "auto" : "smooth" });
      }
      const listRect = tablist.getBoundingClientRect();
      const tabRect = active.tab.getBoundingClientRect();
      if (tabRect.left < listRect.left || tabRect.right > listRect.right) {
        tablist.scrollTo({
          left: active.tab.offsetLeft - 12,
          behavior: prefersReduced ? "auto" : "smooth",
        });
      }
    }

    function activate(index, options = {}) {
      if (!items[index]) return;
      const scroll = options.scroll !== false;
      const updateHash = options.updateHash !== false;

      allMode = false;
      all.setAttribute("aria-pressed", "false");
      tablist.hidden = false;
      current = index;
      setPanelState();
      updateTabs();
      if (motionApi) {
        if (options.motion === false) motionApi.stopAll();
        else motionApi.play(items[current].frame);
      }
      if (updateHash) setHash(`#${items[current].panelId}`);
      if (scroll) window.requestAnimationFrame(scrollToActiveBoard);
    }

    goToPanel = (panelId) => {
      const index = items.findIndex((item) => item.panelId === panelId);
      if (index < 0) return false;
      activate(index);
      return true;
    };

    goToBoard = (boardId, frameNumber = 1) => {
      const panels = panelsByBoard.get(boardId);
      if (!panels || !panels.length) return false;
      const safeFrame = Math.min(Math.max(Number(frameNumber) || 1, 1), panels.length);
      return goToPanel(panels[safeFrame - 1]);
    };

    activateFrame = (frameEl, options = {}) => {
      const index = items.findIndex((item) => item.frame === frameEl);
      if (index < 0) return null;
      activate(index, options);
      return items[index];
    };

    locateScreen = (target) => {
      const panels = panelsByBoard.get(target.board);
      if (!panels || !panels.length) return null;
      const safeFrame = Math.min(Math.max(Number(target.frame) || 1, 1), panels.length);
      const item = items.find((entry) => entry.panelId === panels[safeFrame - 1]);
      return item ? { frame: item.frame, index: items.indexOf(item) } : null;
    };

    function setAll(value, options = {}) {
      allMode = value;
      all.setAttribute("aria-pressed", value ? "true" : "false");
      tablist.hidden = value;

      if (value) {
        boards.forEach((board) => { board.hidden = false; });
        items.forEach((item) => { item.frame.hidden = false; });
        document.querySelectorAll(".frames").forEach((el) => el.classList.remove("is-filtered"));
        window.requestAnimationFrame(fitAll);
        if (motionApi) motionApi.playAll();
        if (options.updateHash !== false) setHash("#todas");
      } else {
        setPanelState();
        updateTabs();
        if (motionApi) motionApi.play(items[current].frame);
        if (options.updateHash !== false) setHash(`#${items[current].panelId}`);
      }
    }

    tablist.addEventListener("click", (event) => {
      const tab = event.target.closest('[role="tab"]');
      if (!tab || !tablist.contains(tab)) return;
      const index = items.findIndex((item) => item.tab === tab);
      if (index >= 0) activate(index);
    });

    tablist.addEventListener("keydown", (event) => {
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(event.key)) return;
      let index = items.findIndex((item) => item.tab === document.activeElement);
      if (index < 0) index = current;
      let next = index;
      if (event.key === "ArrowRight") next = (index + 1) % items.length;
      if (event.key === "ArrowLeft") next = (index - 1 + items.length) % items.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = items.length - 1;
      event.preventDefault();
      items[next].tab.focus();
      activate(next);
    });

    all.addEventListener("click", () => {
      setAll(!allMode);
    });

    const hash = decodeURIComponent(window.location.hash.replace("#", ""));
    if (hash === "todas") {
      setAll(true, { updateHash: false });
    } else {
      let initial = items.findIndex((item) => item.panelId === hash || item.tabId === hash);
      if (initial < 0) initial = items.findIndex((item) => item.boardId === hash);
      activate(initial >= 0 ? initial : 0, { scroll: false, updateHash: false });
    }

    window.addEventListener("hashchange", () => {
      const value = decodeURIComponent(window.location.hash.replace("#", ""));
      if (value === "todas") {
        setAll(true, { updateHash: false });
        return;
      }
      const target = items.find((item) => item.panelId === value || item.tabId === value)
        || items.find((item) => item.boardId === value);
      if (target) activate(items.indexOf(target), { updateHash: false });
    });
  }

  function initDemoControls() {
    const main = document.querySelector(".review-main");
    if (!main) return;

    const pageNo = pageNumber();
    const SELECTOR = [
      ".site-nav a",
      ".m-tab",
      ".pt__nav a",
      ".rail__link",
      ".plate__nav-list a",
      ".detail-tabs button",
      ".site-search__tabs button",
      ".segmented button",
      ".view-toggle span",
      ".ptab",
      ".crm-tabs span",
      ".site-search__quick .chip",
      ".filter-opt",
      ".property-card__fav",
      ".property-card__link",
      ".site-head__actions a",
      ".site-footer a",
      ".site .btn",
      ".active-chip button",
      ".pagination button",
      ".filters__clear",
    ].join(", ");

    function directText(el) {
      return Array.from(el.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    }

    function setGroupActive(item) {
      const parent = item.parentElement;
      if (!parent) return;
      Array.from(parent.children).forEach((child) => {
        if (!child.classList.contains("is-active")) return;
        child.classList.remove("is-active");
        child.removeAttribute("aria-current");
      });
      item.classList.add("is-active");
      if (item.tagName === "A") item.setAttribute("aria-current", "page");
    }

    function setSegment(item) {
      const parent = item.parentElement;
      if (!parent) return;
      parent.querySelectorAll("button").forEach((button) => {
        button.setAttribute("aria-pressed", button === item ? "true" : "false");
      });
    }

    const PAGE_FILES = {
      "01": "01-site.html",
      "02": "02-gestao.html",
      "03": "03-locacao-financeiro.html",
      "04": "04-portal.html",
      "05": "05-app.html",
      "06": "06-crm.html",
      "07": "07-arquitetura.html",
    };

    const RAIL_ROUTES = {
      Painel: { page: "02", board: "g1" },
      "Minha agenda": { page: "06", board: "c3" },
      "Imóveis": { page: "02", board: "g2" },
      Pessoas: { page: "02", board: "g4" },
      Contratos: { page: "03", board: "l1" },
      Vistorias: { page: "02", board: "g5" },
      "Cobranças": { page: "03", board: "l2" },
      Repasses: { page: "03", board: "l4" },
      "Conciliação": { page: "03", board: "l5" },
      Atendimento: { page: "02", board: "g6" },
      CRM: { page: "06", board: "c1" },
      Campanhas: { page: "06", board: "c4" },
      "Relatórios": { page: "02", board: "g7" },
      "Equipe e permissões": { page: "02", board: "g3" },
      Auditoria: { page: "02", board: "g8" },
    };

    const SITE_ROUTES = {
      Comprar: { board: "b2" },
      Alugar: { board: "b5" },
      "Lançamentos": { board: "b6" },
      Sobre: { board: "b7" },
      Contato: { board: "b8" },
    };

    const SITE_CTA_ROUTES = {
      "Área do cliente": { page: "04", board: "p1" },
      "Portal do cliente": { page: "04", board: "p1" },
      "Ver imóvel": { board: "b3" },
      "Anunciar imóvel": { board: "b8" },
      "Falar com a Iterlex": { board: "b8" },
    };

    const SITE_MOBILE_ROUTES = {
      "Início": { board: "b4", frame: 1 },
      Buscar: { board: "b4", frame: 3 },
      Favoritos: { board: "b9", frame: 1 },
      Conta: { board: "b9", frame: 2 },
    };

    const APP_ROUTES = {
      "Início": { board: "a1", frame: 1 },
      Financeiro: { board: "a1", frame: 2 },
      "Solicitações": { board: "a2", frame: 1 },
      Documentos: { board: "a2", frame: 2 },
      Perfil: { board: "a2", frame: 3 },
    };

    function portalTarget(item) {
      const label = directText(item);
      const nav = item.closest(".pt__nav");
      const tenant = !!nav && nav.textContent.includes("Minha casa");
      const routes = tenant
        ? {
            "Minha casa": { board: "p3" },
            Pagamentos: { board: "p8" },
            "Solicitações": { board: "p4" },
            Documentos: { board: "p9" },
          }
        : {
            "Visão geral": { board: "p1" },
            "Meus imóveis": { board: "p6" },
            Financeiro: { board: "p2" },
            Documentos: { board: "p7" },
            "Solicitações": { board: "p10" },
          };
      return routes[label] || null;
    }

    function navTarget(item) {
      if (pageNo === "07" && item.matches(".plate__nav-list a")) {
        const index = Array.from(item.parentElement.children).indexOf(item) + 1;
        return { board: `a${index}` };
      }
      if (item.matches(".site-nav a")) return SITE_ROUTES[directText(item)] || null;
      if (item.matches(".m-tab")) {
        if (pageNo === "05") return APP_ROUTES[directText(item)] || null;
        if (pageNo === "01") return SITE_MOBILE_ROUTES[directText(item)] || null;
        return null;
      }
      if (item.matches(".pt__nav a")) return portalTarget(item);
      if (item.matches(".rail__link")) return RAIL_ROUTES[directText(item)] || null;
      return null;
    }

    function contextQuery() {
      const current = new URLSearchParams(window.location.search);
      const query = new URLSearchParams();
      ["tenant", "present", "embed", "draft"].forEach((key) => {
        if (current.has(key)) query.set(key, current.get(key));
      });
      const value = query.toString();
      return value ? `?${value}` : "";
    }

    function goToScreen(target) {
      if (!target) return false;
      const targetPage = target.page || pageNo;
      const href = targetPage === pageNo
        ? null
        : `${PAGE_FILES[targetPage] || PAGE_FILES[pageNo]}${contextQuery()}#${target.board}`;

      if (href) {
        if (previewOpen) {
          const dialog = previewOpen.dialog;
          dialog.addEventListener("close", () => window.setTimeout(() => { window.location.href = href; }, 0), { once: true });
          dialog.close();
          return true;
        }
        window.location.href = href;
        return true;
      }

      if (previewOpen && locateScreen) {
        const located = locateScreen(target);
        if (located && previewOpen.show(located, { focusStage: true })) return true;
      }

      if (!goToBoard) return false;
      return goToBoard(target.board, target.frame || 1);
    }

    document.querySelectorAll(SELECTOR).forEach((el) => {
      el.classList.add("is-demo-click");
      if (!el.matches("a, button, input, select, textarea") && !el.hasAttribute("tabindex")) {
        el.tabIndex = 0;
      }
      if (el.tagName === "SPAN") el.setAttribute("role", "button");
      if (el.matches(".filter-opt")) {
        el.setAttribute("role", "checkbox");
        el.setAttribute("aria-checked", el.querySelector(".checkbox--checked") ? "true" : "false");
      }
      if (el.matches(".view-toggle span, .ptab, .site-search__quick .chip")) {
        const on = el.classList.contains("is-active") || el.classList.contains("is-on");
        el.setAttribute("aria-pressed", on ? "true" : "false");
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const el = event.target.closest(".is-demo-click");
      if (!el || el.matches("a, button")) return;
      event.preventDefault();
      el.click();
    });

    document.addEventListener("click", (event) => {
      const screen = event.target.closest(".screen, .phone");
      if (!screen) return;

      const anchor = event.target.closest('a[href^="#"]');
      if (anchor) event.preventDefault();

      const item = event.target.closest(SELECTOR);
      if (!item || !screen.contains(item)) return;

      if (item.matches(".active-chip button")) {
        const chip = item.closest(".active-chip");
        if (chip) chip.remove();
        return;
      }

      if (item.matches(".property-card__fav")) {
        const on = item.classList.toggle("is-active");
        item.setAttribute("aria-pressed", on ? "true" : "false");
        item.setAttribute("aria-label", on ? "Remover dos favoritos" : "Favoritar imóvel");
        return;
      }

      if (item.matches(".filter-opt")) {
        const box = item.querySelector(".checkbox");
        if (!box) return;
        const on = box.classList.toggle("checkbox--checked");
        item.setAttribute("aria-checked", on ? "true" : "false");
        return;
      }

      if (item.matches(".site-search__quick .chip")) {
        const on = item.classList.toggle("is-on");
        item.setAttribute("aria-pressed", on ? "true" : "false");
        return;
      }

      if (item.matches(".segmented button")) {
        setSegment(item);
        return;
      }

      if (item.matches(".pagination button")) {
        const label = item.textContent.trim();
        if (!/^\d+$/.test(label)) return;
        setGroupActive(item);
        return;
      }

      if (item.matches(".filters__clear")) {
        if (!directText(item).startsWith("Limpar")) return;
        screen.querySelectorAll(".filter-opt").forEach((opt) => {
          const box = opt.querySelector(".checkbox--checked");
          if (box) box.classList.remove("checkbox--checked");
          opt.setAttribute("aria-checked", "false");
        });
        return;
      }

      if (item.matches(".site-search__tabs button")) {
        const searchTarget = SITE_ROUTES[directText(item)];
        if (searchTarget) {
          goToScreen(searchTarget);
          return;
        }
      }

      if (pageNo === "01") {
        const ctaTarget = SITE_CTA_ROUTES[directText(item)];
        if (ctaTarget) {
          goToScreen(ctaTarget);
          return;
        }
      }

      if (item.matches(".detail-tabs button, .site-search__tabs button, .view-toggle span, .ptab, .crm-tabs span")) {
        setGroupActive(item);
        if (item.matches(".view-toggle span, .ptab")) item.setAttribute("aria-pressed", "true");
        item.parentElement.querySelectorAll(".view-toggle span, .ptab").forEach((sibling) => {
          if (sibling !== item) sibling.setAttribute("aria-pressed", "false");
        });
        return;
      }

      if (item.matches(".site-nav a, .m-tab, .pt__nav a, .rail__link, .plate__nav-list a")) {
        const target = navTarget(item);
        if (target) {
          goToScreen(target);
          return;
        }
        setGroupActive(item);
      }
    });
  }

  function initAcceptance() {
    const form = document.querySelector("[data-acceptance]");
    if (!form || form.dataset.acceptanceReady === "true") return;
    form.dataset.acceptanceReady = "true";

    const STORAGE_KEY = "interlex:aceite:fase-0:v1";
    const labels = { aceito: "Aceito", ajuste: "Aceito com ajuste", recusado: "Não aceito" };
    const items = Array.from(form.querySelectorAll("[data-acceptance-item]"));
    if (!items.length) return;

    const done = form.querySelector("[data-accept-done]");
    const meter = form.querySelector("[data-accept-meter]");
    const download = form.querySelector("[data-accept-download]");
    const clear = form.querySelector("[data-accept-reset]");
    const status = form.querySelector("[data-accept-status]");
    let state = readState();
    let storageFailed = false;

    function readState() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (error) {
        return {};
      }
    }

    function saveState() {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        storageFailed = false;
      } catch (error) {
        storageFailed = true;
      }
    }

    function clearError(item) {
      const field = item.querySelector("[data-note-field]");
      const error = item.querySelector("[data-note-error]");
      if (error) error.hidden = true;
      if (!field) return;
      field.removeAttribute("aria-invalid");
      const ids = (field.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter((id) => id && id !== (error ? error.id : ""));
      if (ids.length) field.setAttribute("aria-describedby", ids.join(" "));
      else field.removeAttribute("aria-describedby");
    }

    function showError(item) {
      const field = item.querySelector("[data-note-field]");
      const error = item.querySelector("[data-note-error]");
      if (!field || !error) return;
      error.hidden = false;
      field.setAttribute("aria-invalid", "true");
      const ids = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
      if (error.id && !ids.includes(error.id)) ids.push(error.id);
      field.setAttribute("aria-describedby", ids.join(" "));
    }

    function syncNote(item) {
      const checked = item.querySelector('input[type="radio"]:checked');
      const note = item.querySelector("[data-note]");
      const field = item.querySelector("[data-note-field]");
      if (!note || !field) return;
      const needed = Boolean(checked && checked.value !== "aceito");
      note.hidden = !needed;
      field.required = needed;
      if (!needed) clearError(item);
    }

    function answeredItems() {
      return items.filter((item) => item.querySelector('input[type="radio"]:checked'));
    }

    function pendingNotes() {
      return answeredItems().filter((item) => {
        const checked = item.querySelector('input[type="radio"]:checked');
        const field = item.querySelector("[data-note-field]");
        return checked.value !== "aceito" && (!field || field.value.trim().length < 3);
      });
    }

    function update() {
      const answered = answeredItems().length;
      if (done) done.textContent = String(answered);
      if (meter) {
        meter.setAttribute("aria-valuenow", String(answered));
        meter.setAttribute("aria-valuemax", String(items.length));
        meter.style.setProperty("--accept-fill", `${(answered / items.length) * 100}%`);
      }
      if (download) download.disabled = answered === 0;
      if (status) {
        if (storageFailed) {
          status.textContent = "Não foi possível salvar neste navegador. Baixe o resumo antes de fechar.";
        } else {
          status.textContent = answered
            ? `${answered} de ${items.length} pontos registrados neste navegador.`
            : "As respostas ficam salvas neste navegador.";
        }
      }
    }

    function persist(item, value) {
      const front = item.dataset.front;
      if (!front) return;
      const field = item.querySelector("[data-note-field]");
      state[front] = { value, note: field ? field.value : "" };
      saveState();
    }

    function formatDate() {
      try {
        return new Intl.DateTimeFormat("pt-BR", {
          dateStyle: "short",
          timeStyle: "short",
          timeZone: "America/Sao_Paulo",
        }).format(new Date());
      } catch (error) {
        return new Date().toLocaleString("pt-BR");
      }
    }

    function buildSummary() {
      const totals = { aceito: 0, ajuste: 0, recusado: 0, vazio: 0 };
      const lines = [
        "iMoview · Aceite da Fase 0",
        `Registrado em ${formatDate()} (horário de Brasília)`,
        `Origem: ${window.location.href.split("#")[0]}`,
        "",
      ];

      items.forEach((item) => {
        const checked = item.querySelector('input[type="radio"]:checked');
        const name = (item.querySelector(".accept__name")?.textContent || "").trim();
        const field = item.querySelector("[data-note-field]");
        lines.push(`${item.dataset.front || ""} · ${name}`);
        if (!checked) {
          totals.vazio += 1;
          lines.push("   Resposta: sem resposta");
        } else {
          totals[checked.value] = (totals[checked.value] || 0) + 1;
          lines.push(`   Resposta: ${labels[checked.value] || checked.value}`);
          const note = field ? field.value.trim() : "";
          if (checked.value !== "aceito" && note) {
            lines.push(`   Ajuste: ${note.replace(/\s*\n\s*/g, " ")}`);
          }
        }
        lines.push("");
      });

      const answered = items.length - totals.vazio;
      const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
      lines.push(
        "Resumo",
        `${answered} de ${items.length} pontos respondidos`,
        plural(totals.aceito, "ponto aceito", "pontos aceitos"),
        plural(totals.ajuste, "ponto com ajuste", "pontos com ajuste"),
        plural(totals.recusado, "ponto não aceito", "pontos não aceitos"),
        totals.vazio ? plural(totals.vazio, "ponto sem resposta", "pontos sem resposta") : "Nenhum ponto sem resposta"
      );
      return lines.join("\n");
    }

    form.addEventListener("change", (event) => {
      const radio = event.target.closest('input[type="radio"]');
      if (!radio) return;
      const item = radio.closest("[data-acceptance-item]");
      if (!item) return;
      persist(item, radio.value);
      syncNote(item);
      clearError(item);
      update();
    });

    form.addEventListener("input", (event) => {
      const field = event.target.closest("[data-note-field]");
      if (!field) return;
      const item = field.closest("[data-acceptance-item]");
      const checked = item ? item.querySelector('input[type="radio"]:checked') : null;
      if (!item || !checked) return;
      if (field.value.trim().length >= 3) clearError(item);
      state[item.dataset.front] = { value: checked.value, note: field.value };
      saveState();
      update();
    });

    if (download) {
      download.addEventListener("click", () => {
        const pending = pendingNotes();
        if (pending.length) {
          pending.forEach(showError);
          if (status) {
            status.textContent = pending.length === 1
              ? "Falta descrever o ajuste de 1 ponto."
              : `Falta descrever o ajuste de ${pending.length} pontos.`;
          }
          const field = pending[0].querySelector("[data-note-field]");
          if (field) field.focus();
          return;
        }

        const blob = new Blob(["\ufeff", buildSummary()], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `imoview-aceite-${new Date().toISOString().slice(0, 10)}.txt`;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (status) status.textContent = "Resumo baixado. Envie o arquivo para registrar o aceite.";
      });
    }

    if (clear) {
      clear.addEventListener("click", () => {
        if (!window.confirm("Apagar as respostas registradas neste navegador?")) return;
        state = {};
        try {
          window.localStorage.removeItem(STORAGE_KEY);
        } catch (error) {
          /* sem armazenamento local */
        }
        form.reset();
        items.forEach((item) => {
          syncNote(item);
          clearError(item);
        });
        update();
        if (status) status.textContent = "Respostas apagadas.";
      });
    }

    items.forEach((item) => {
      const entry = state[item.dataset.front];
      if (entry && typeof entry === "object") {
        const radio = entry.value
          ? item.querySelector(`input[type="radio"][value="${entry.value}"]`)
          : null;
        if (radio) radio.checked = true;
        const field = item.querySelector("[data-note-field]");
        if (field && typeof entry.note === "string") field.value = entry.note;
      }
      syncNote(item);
      clearError(item);
    });

    update();
  }

  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        const frame = entry.target.closest(".frame");
        if (frame) fit(frame);
      });
    });
    document.querySelectorAll(".frame__viewport").forEach((el) => ro.observe(el));
  }

  window.addEventListener("load", fitAll);
  window.addEventListener("resize", () => {
    window.requestAnimationFrame(fitAll);
  });
  document.addEventListener("DOMContentLoaded", fitAll);
  fitAll();

  motionApi = initMotion();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initTabs);
    document.addEventListener("DOMContentLoaded", initAcceptance);
    document.addEventListener("DOMContentLoaded", initDemoControls);
  } else {
    initTabs();
    initAcceptance();
    initDemoControls();
  }
})();
