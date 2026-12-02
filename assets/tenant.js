/* iMoview Studio — modo demonstração das frentes.
   Lê ?tenant=<slug>, aplica o tenant e monta a navegação de telas. */
(function () {
  "use strict";

  var params = new URLSearchParams(window.location.search);
  var slug = params.get("tenant");
  if (!slug) return;

  var present = params.get("present") === "1";
  var embed = params.get("embed") === "1";
  var draft = params.get("draft") === "1";
  var requestedScreen = Number(params.get("screen") || 0);
  var tabs = [];
  var active = 0;
  var tenant = null;

  var cachedTenant = null;
  try {
    cachedTenant = window.InterlexTenant && window.InterlexTenant.getCachedTenant
      ? window.InterlexTenant.getCachedTenant(slug)
      : null;
  } catch (error) {
    cachedTenant = null;
  }
  if (!cachedTenant) document.documentElement.classList.add("tenant-loading");
  if (present) document.documentElement.classList.add("is-presenting");
  if (embed) document.documentElement.classList.add("tenant-embed");
  if (draft) document.documentElement.classList.add("tenant-draft");

  function clean(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function pageNumber() {
    var match = document.title.match(/^(\d{2})/);
    return match ? match[1] : "";
  }

  var frontId = pageNumber();

  function tenantQuery(extra) {
    var query = "tenant=" + encodeURIComponent(slug);
    if (draft) query += "&draft=1";
    if (extra) query += "&" + extra;
    return query;
  }

  function fitPresent() {
    if (!present) return;
    var frame = document.querySelector(".frame:not([hidden])");
    if (!frame) return;
    var viewport = frame.querySelector(".frame__viewport");
    var screen = frame.querySelector(".screen, .phone");
    if (!viewport || !screen) return;
    var w = Number(frame.dataset.frameW || screen.offsetWidth || 1440);
    var h = Number(frame.dataset.frameH || screen.offsetHeight || 900);
    var availableW = viewport.clientWidth;
    var availableH = viewport.clientHeight;
    if (!availableW) return;
    var scale = Math.min(availableW / w, 1);
    frame.style.setProperty("--frame-scale", String(scale));
    frame.style.setProperty("--frame-left", Math.max(0, (availableW - w * scale) / 2).toFixed(1) + "px");
    var scaledH = h * scale;
    frame.style.setProperty("--frame-top", scaledH < availableH ? Math.max(0, (availableH - scaledH) / 2).toFixed(1) + "px" : "0px");
  }

  function scheduleFit() {
    if (!present) return;
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(fitPresent);
    });
  }

  function togglePreview() {
    var open = document.querySelector(".preview[open]");
    if (open) {
      open.close();
      return;
    }
    var button = document.querySelector(".board:not([hidden]) [data-zoom]");
    if (!button) {
      var frame = document.querySelector(".frame:not([hidden])");
      var board = frame && frame.closest(".board");
      button = board && board.querySelector("[data-zoom]");
    }
    if (button) button.click();
  }

  function preserveCrossPageContext() {
    document.addEventListener("click", function (event) {
      var link = event.target.closest("a[href]");
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      var raw = link.getAttribute("href");
      if (!raw || raw.charAt(0) === "#") return;
      var lower = raw.toLowerCase();
      if (lower.indexOf("http:") === 0 || lower.indexOf("https:") === 0 || lower.indexOf("mailto:") === 0 || lower.indexOf("tel:") === 0) return;
      var url;
      try {
        url = new URL(raw, window.location.href);
      } catch (error) {
        return;
      }
      if (url.origin !== window.location.origin) return;
      var file = url.pathname.split("/").pop() || "";
      if (!/^0[1-7]-[^/]+\.html$/.test(file)) return;
      var current = new URLSearchParams(window.location.search);
      ["tenant", "present", "embed", "draft"].forEach(function (key) {
        if (current.has(key)) url.searchParams.set(key, current.get(key));
      });
      link.setAttribute("href", file + url.search + url.hash);
    }, true);
  }

  function buildBar() {
    if (embed || document.querySelector(".tenant-bar")) return;
    var brand = tenant.brand || {};
    var bar = document.createElement("div");
    bar.className = "tenant-bar";

    var link = document.createElement("a");
    link.className = "tenant-bar__brand";
    link.href = "demo.html?" + tenantQuery();

    var mark = document.createElement("span");
    mark.className = "tenant-bar__mark";
    mark.textContent = brand.monogram || window.InterlexTenant.initials(brand.name);

    var copy = document.createElement("span");
    copy.className = "tenant-bar__copy";
    var strong = document.createElement("strong");
    strong.textContent = brand.name || "Imobiliária";
    var small = document.createElement("small");
    small.textContent = brand.tagline || "";
    copy.append(strong, small);
    link.append(mark, copy);

    var address = document.createElement("span");
    address.className = "tenant-bar__addr";
    address.textContent = window.InterlexTenant.addressLine(tenant.address);

    var actions = document.createElement("span");
    actions.className = "tenant-bar__actions";
    if (present) {
      var zoom = document.createElement("button");
      zoom.type = "button";
      zoom.className = "tenant-bar__zoom";
      zoom.textContent = "Ver 1:1";
      zoom.addEventListener("click", togglePreview);
      actions.append(zoom);
    }
    var demo = document.createElement("a");
    demo.href = "demo.html?" + tenantQuery("front=" + (frontId || "01"));
    demo.textContent = present ? "Voltar" : "Apresentar";
    var studio = document.createElement("a");
    studio.href = "studio.html?tenant=" + encodeURIComponent(slug);
    studio.textContent = "Studio";
    actions.append(demo, studio);

    bar.append(link, address, actions);
    document.body.prepend(bar);
    document.documentElement.classList.add("has-tenant-bar");
    document.documentElement.style.setProperty("--tenant-bar-h", (bar.offsetHeight || 56) + "px");
  }

  function selectScreen(index) {
    if (!tabs.length) return;
    var next = Math.max(0, Math.min(tabs.length - 1, Number(index) || 0));
    active = next;
    tabs[next].click();
    tabs.forEach(function (tab, i) {
      tab.setAttribute("aria-selected", i === next ? "true" : "false");
      tab.tabIndex = i === next ? 0 : -1;
    });
    if (present && !embed) {
      var url = new URL(window.location.href);
      url.searchParams.set("screen", String(next));
      window.history.replaceState(null, "", url);
    }
    scheduleFit();
    notifyParent();
  }

  function notifyParent() {
    if (window.parent === window) return;
    window.parent.postMessage({
      type: "interlex:tabs",
      tabs: tabs.map(function (tab) { return clean(tab.textContent); }),
      active: active,
      slug: slug,
      front: frontId,
    }, "*");
  }

  function setupTabs() {
    tabs = Array.prototype.slice.call(document.querySelectorAll(".board-tabs__tab"));
    if (!tabs.length) return;
    var all = document.querySelector(".board-tabs__all");
    if (all) all.hidden = true;

    var index = requestedScreen;
    if (!Number.isFinite(index) || index < 0 || index >= tabs.length) index = 0;
    var hash = decodeURIComponent(window.location.hash.replace("#", ""));
    if (!params.has("screen") && hash && hash !== "todas") {
      var selected = tabs.findIndex(function (tab) { return tab.getAttribute("aria-selected") === "true"; });
      if (selected >= 0) index = selected;
    }
    if (!params.has("screen") && !hash && window.innerWidth < 700) {
      var mobile = tabs.findIndex(function (tab) { return /mobile/i.test(tab.textContent); });
      if (mobile >= 0) index = mobile;
    }
    selectScreen(index);
  }

  function setupMessages() {
    window.addEventListener("message", function (event) {
      if (event.source !== window.parent) return;
      var data = event.data || {};
      if (data.type === "interlex:screen") selectScreen(data.index);
      if (data.type === "interlex:zoom") togglePreview();
    });
  }

  function showError(error) {
    document.documentElement.classList.remove("tenant-loading");
    var banner = document.createElement("div");
    banner.className = "tenant-error";
    banner.setAttribute("role", "alert");
    banner.textContent = "Demonstração indisponível: " + (error && error.message ? error.message : "erro ao carregar o cliente.");
    document.body.prepend(banner);
  }

  function setupFit() {
    if (!present) return;
    window.addEventListener("resize", scheduleFit);
    window.addEventListener("orientationchange", scheduleFit);
    if (window.ResizeObserver) {
      var main = document.querySelector(".review-main");
      if (main) new ResizeObserver(scheduleFit).observe(main);
    }
  }

  async function boot() {
    preserveCrossPageContext();
    try {
      tenant = await window.InterlexTenant.loadTenant(slug);
      if (tenant.slug && tenant.slug !== slug) {
        slug = tenant.slug;
        try {
          var url = new URL(window.location.href);
          if (url.searchParams.has("tenant")) {
            url.searchParams.set("tenant", slug);
            window.history.replaceState(null, "", url);
          }
        } catch (error) {
          /* histórico indisponível */
        }
      }
      window.InterlexTenant.applyTenant(tenant);
      buildBar();
      if (present) setupTabs();
      setupMessages();
      setupFit();
      scheduleFit();
      notifyParent();
    } catch (error) {
      showError(error);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
