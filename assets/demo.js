/* iMoview Studio — shell de demonstração.
   Sete frentes, cliente por slug, telas por postMessage e link com QR. */
(function () {
  "use strict";

  var RAW_INDEX = "https://raw.githubusercontent.com/killermk/interlex-demos/main/tenants/index.json";
  var LOCAL_INDEX = "data/tenants/index.json";
  var SLUG_ALIASES = { interlex: "iterlex" };

  var FRONTS = [
    { id: "01", file: "01-site.html", short: "Site", title: "Site e conversão" },
    { id: "02", file: "02-gestao.html", short: "Gestão", title: "Gestão administrativa" },
    { id: "03", file: "03-locacao-financeiro.html", short: "Locação", title: "Locação e financeiro" },
    { id: "04", file: "04-portal.html", short: "Portal", title: "Portal do cliente" },
    { id: "05", file: "05-app.html", short: "App", title: "App e PWA" },
    { id: "06", file: "06-crm.html", short: "CRM", title: "CRM e captação" },
    { id: "07", file: "07-arquitetura.html", short: "Arquitetura", title: "Arquitetura e segurança" },
  ];

  var params = new URLSearchParams(window.location.search);
  var state = {
    slug: String(params.get("tenant") || "").trim(),
    front: String(params.get("front") || "01").padStart(2, "0"),
    screen: Math.max(0, Number(params.get("screen") || 0)),
    draft: params.get("draft") === "1",
    tabs: [],
    tenants: [],
    name: "",
  };

  if (SLUG_ALIASES[state.slug]) state.slug = SLUG_ALIASES[state.slug];

  var el = {
    tenantSelect: document.getElementById("tenant-select"),
    frontSelect: document.getElementById("front-select"),
    fronts: document.getElementById("fronts"),
    viewer: document.getElementById("viewer"),
    loading: document.getElementById("loading"),
    loadingText: document.getElementById("loading-text"),
    screens: document.getElementById("screens"),
    screenCount: document.getElementById("screen-count"),
    prev: document.getElementById("prev-screen"),
    next: document.getElementById("next-screen"),
    zoom: document.getElementById("zoom-screen"),
    share: document.getElementById("share-button"),
    dialog: document.getElementById("share-dialog"),
    shareClose: document.getElementById("share-close"),
    shareUrl: document.getElementById("share-url"),
    shareQr: document.getElementById("share-qr"),
    shareOpen: document.getElementById("share-open"),
    copy: document.getElementById("copy-url"),
    toast: document.getElementById("toast"),
    draftBadge: document.getElementById("draft-badge"),
  };

  var loadTimer = null;
  var toastTimer = null;

  function clean(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function currentFront() {
    return FRONTS.find(function (front) { return front.id === state.front; }) || FRONTS[0];
  }

  function currentTenant() {
    return state.tenants.find(function (tenant) { return tenant.slug === state.slug; }) || null;
  }

  function draftName(slug) {
    if (!state.draft) return "";
    try {
      var raw = window.localStorage.getItem("interlex:draft:" + slug);
      if (!raw) return "";
      var draft = JSON.parse(raw);
      return draft && draft.brand && draft.brand.name ? draft.brand.name : "";
    } catch (error) {
      return "";
    }
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function toast(message) {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.toast.hidden = true; }, 2600);
  }

  function showLoading(message) {
    if (!el.loading) return;
    el.loading.hidden = false;
    el.loading.classList.remove("is-fading");
    if (el.loadingText) el.loadingText.textContent = message || "Carregando demonstração…";
    window.clearTimeout(loadTimer);
    loadTimer = window.setTimeout(function () {
      if (!state.tabs.length && el.loadingText) {
        el.loadingText.textContent = "Ainda carregando. Confira a conexão e recarregue a página.";
      }
    }, 12000);
  }

  function hideLoading() {
    window.clearTimeout(loadTimer);
    if (!el.loading || el.loading.hidden) return;
    el.loading.classList.add("is-fading");
    window.setTimeout(function () {
      if (!el.loading) return;
      el.loading.hidden = true;
      el.loading.classList.remove("is-fading");
    }, 320);
  }

  async function loadIndex() {
    var sources = [RAW_INDEX, LOCAL_INDEX];
    for (var i = 0; i < sources.length; i += 1) {
      try {
        var response = await fetch(sources[i] + "?v=" + Date.now(), { cache: "no-store" });
        if (!response.ok) continue;
        var data = await response.json();
        if (data && Array.isArray(data.tenants)) return data.tenants;
      } catch (error) {
        /* tenta a próxima fonte */
      }
    }
    return null;
  }

  function renderTenants() {
    if (!el.tenantSelect) return;
    el.tenantSelect.replaceChildren();
    var seen = {};
    state.tenants.forEach(function (tenant) {
      if (!tenant || !tenant.slug || SLUG_ALIASES[tenant.slug] || seen[tenant.slug]) return;
      seen[tenant.slug] = true;
      var localName = tenant.slug === state.slug ? draftName(tenant.slug) : "";
      var option = document.createElement("option");
      option.value = tenant.slug;
      option.textContent = (localName || tenant.name || tenant.slug) + (tenant.status === "draft" ? " · rascunho" : "");
      el.tenantSelect.append(option);
    });
    if (state.slug && !seen[state.slug]) {
      var extra = document.createElement("option");
      extra.value = state.slug;
      extra.textContent = draftName(state.slug) || state.slug;
      el.tenantSelect.append(extra);
    }
    if (state.slug) el.tenantSelect.value = state.slug;
  }

  function renderFronts() {
    if (!el.fronts || !el.frontSelect) return;
    el.fronts.replaceChildren();
    el.frontSelect.replaceChildren();
    FRONTS.forEach(function (front) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "demo-front";
      button.dataset.front = front.id;
      button.setAttribute("aria-pressed", front.id === state.front ? "true" : "false");
      button.setAttribute("aria-label", "Frente " + front.id + " · " + front.title);
      var index = document.createElement("b");
      index.textContent = front.id;
      var label = document.createElement("span");
      label.textContent = front.short;
      button.append(index, label);
      button.addEventListener("click", function () { setFront(front.id); });
      el.fronts.append(button);

      var option = document.createElement("option");
      option.value = front.id;
      option.textContent = front.id + " · " + front.title;
      el.frontSelect.append(option);
    });
    el.frontSelect.value = state.front;
  }

  function renderScreens() {
    if (!el.screens) return;
    el.screens.replaceChildren();
    state.tabs.forEach(function (label, index) {
      var match = clean(label).match(/^(\d{2}(?:\.\d+)?)\s*(.*)$/);
      var number = match ? match[1] : pad(index + 1);
      var text = match ? match[2] : clean(label);
      var button = document.createElement("button");
      button.type = "button";
      button.className = "demo-screen";
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", index === state.screen ? "true" : "false");
      button.tabIndex = index === state.screen ? 0 : -1;
      var idx = document.createElement("span");
      idx.className = "idx";
      idx.textContent = number;
      var name = document.createElement("span");
      name.textContent = text;
      button.append(idx, name);
      button.addEventListener("click", function () { goToScreen(index); });
      el.screens.append(button);
    });
    if (el.screenCount) {
      el.screenCount.textContent = state.tabs.length
        ? pad(state.screen + 1) + " / " + pad(state.tabs.length)
        : "—";
    }
    if (el.prev) el.prev.disabled = !state.tabs.length || state.screen <= 0;
    if (el.next) el.next.disabled = !state.tabs.length || state.screen >= state.tabs.length - 1;
  }

  function syncUrl() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set("tenant", state.slug);
      url.searchParams.set("front", state.front);
      if (state.draft) url.searchParams.set("draft", "1");
      else url.searchParams.delete("draft");
      if (state.screen > 0) url.searchParams.set("screen", String(state.screen));
      else url.searchParams.delete("screen");
      window.history.replaceState(null, "", url);
    } catch (error) {
      /* histórico indisponível em file:// */
    }
  }

  function setFront(frontId, screen) {
    var next = FRONTS.find(function (front) { return front.id === frontId; });
    if (!next) return;
    state.front = next.id;
    state.screen = Math.max(0, Number(screen) || 0);
    state.tabs = [];
    Array.prototype.forEach.call(el.fronts.children, function (button) {
      button.setAttribute("aria-pressed", button.dataset.front === state.front ? "true" : "false");
    });
    if (el.frontSelect) el.frontSelect.value = state.front;
    renderScreens();
    syncUrl();
    loadViewer();
  }

  function loadViewer() {
    if (!state.slug) return;
    var front = currentFront();
    var query = new URLSearchParams();
    query.set("tenant", state.slug);
    query.set("present", "1");
    query.set("embed", "1");
    if (state.draft) query.set("draft", "1");
    if (state.screen > 0) query.set("screen", String(state.screen));
    showLoading("Carregando " + front.title.toLowerCase() + "…");
    el.viewer.src = front.file + "?" + query.toString();
  }

  function prefetchFronts() {
    if (!state.slug) return;
    if (navigator.connection && navigator.connection.saveData) return;
    var query = new URLSearchParams();
    query.set("tenant", state.slug);
    query.set("present", "1");
    query.set("embed", "1");
    if (state.draft) query.set("draft", "1");
    var suffix = "?" + query.toString();
    window.setTimeout(function () {
      FRONTS.forEach(function (front) {
        if (front.id === state.front) return;
        fetch(front.file + suffix, { credentials: "same-origin", cache: "force-cache" }).catch(function () {
          /* prefetch opcional */
        });
      });
    }, 900);
  }

  function goToScreen(index) {
    if (!state.tabs.length) return;
    var next = Math.max(0, Math.min(state.tabs.length - 1, Number(index) || 0));
    state.screen = next;
    renderScreens();
    syncUrl();
    if (el.viewer.contentWindow) {
      el.viewer.contentWindow.postMessage({ type: "interlex:screen", index: next }, "*");
    }
    var selected = el.screens.querySelector('[aria-selected="true"]');
    if (selected) selected.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }

  function shareUrl() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set("tenant", state.slug);
      url.searchParams.set("front", state.front);
      if (state.screen > 0) url.searchParams.set("screen", String(state.screen));
      else url.searchParams.delete("screen");
      return url.toString();
    } catch (error) {
      return window.location.href;
    }
  }

  function openShare() {
    if (!state.slug) {
      toast("Escolha um cliente antes de compartilhar.");
      return;
    }
    if (state.draft) {
      toast("Esta é uma prévia local. Salve o cliente no Studio para gerar o link público.");
      return;
    }
    var url = shareUrl();
    el.shareUrl.value = url;
    el.shareOpen.href = url;
    el.shareQr.src = "https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=12&data=" + encodeURIComponent(url);
    el.dialog.showModal();
  }

  async function copyLink() {
    var url = el.shareUrl.value;
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copiado.");
    } catch (error) {
      el.shareUrl.select();
      try { document.execCommand("copy"); toast("Link copiado."); }
      catch (fallbackError) { toast("Selecione o endereço e copie manualmente."); }
    }
    var previous = el.copy.textContent;
    el.copy.textContent = "Copiado";
    window.setTimeout(function () { el.copy.textContent = previous; }, 1600);
  }

  var fullscreenHome = null;

  function isFullscreen() {
    return document.body.classList.contains("is-fullscreen");
  }

  function syncFullscreenButton() {
    if (!el.zoom) return;
    var on = isFullscreen();
    el.zoom.classList.toggle("demo-zoom--float", on);
    el.zoom.textContent = on ? "Sair 1:1" : "Ver 1:1";
    el.zoom.setAttribute("aria-pressed", on ? "true" : "false");
    el.zoom.setAttribute(
      "aria-label",
      on ? "Sair da tela cheia 1:1" : "Ver a tela atual em 1:1"
    );
  }

  function setFullscreen(on) {
    if (!el.zoom) return;
    if (on && !fullscreenHome) fullscreenHome = el.zoom.parentNode;
    document.body.classList.toggle("is-fullscreen", on);
    if (on) {
      document.body.appendChild(el.zoom);
    } else if (fullscreenHome) {
      fullscreenHome.appendChild(el.zoom);
    }
    syncFullscreenButton();
    try {
      if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () {
          /* o modo CSS continua ativo */
        });
      } else if (!on && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {
          /* o modo CSS já foi encerrado */
        });
      }
    } catch (error) {
      /* o modo CSS continua ativo */
    }
  }

  function toggleFullscreen() {
    setFullscreen(!isFullscreen());
  }

  function bind() {
    el.tenantSelect.addEventListener("change", function () {
      if (el.tenantSelect.value === state.slug) return;
      state.slug = el.tenantSelect.value;
      state.draft = false;
      if (el.draftBadge) el.draftBadge.hidden = true;
      state.screen = 0;
      state.tabs = [];
      var tenant = currentTenant();
      state.name = tenant ? tenant.name || tenant.slug : state.slug;
      document.title = state.name + " — Demonstração iMoview";
      renderScreens();
      syncUrl();
      loadViewer();
      prefetchFronts();
    });

    el.frontSelect.addEventListener("change", function () { setFront(el.frontSelect.value); });
    el.share.addEventListener("click", openShare);
    el.shareClose.addEventListener("click", function () { el.dialog.close(); });
    el.copy.addEventListener("click", copyLink);
    el.dialog.addEventListener("click", function (event) {
      if (event.target === el.dialog) el.dialog.close();
    });
    el.prev.addEventListener("click", function () { goToScreen(state.screen - 1); });
    el.next.addEventListener("click", function () { goToScreen(state.screen + 1); });
    if (el.zoom) {
      el.zoom.addEventListener("click", toggleFullscreen);
    }

    document.addEventListener("fullscreenchange", function () {
      if (!document.fullscreenElement && isFullscreen()) setFullscreen(false);
    });

    el.screens.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      goToScreen(state.screen + (event.key === "ArrowRight" ? 1 : -1));
      var selected = el.screens.querySelector('[aria-selected="true"]');
      if (selected) selected.focus({ preventScroll: true });
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && isFullscreen()) {
        event.preventDefault();
        setFullscreen(false);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      var tag = (event.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") return;
      if (el.dialog.open) return;
      event.preventDefault();
      goToScreen(state.screen + (event.key === "ArrowRight" ? 1 : -1));
    });

    window.addEventListener("message", function (event) {
      if (event.source !== el.viewer.contentWindow) return;
      var data = event.data || {};
      if (data.type !== "interlex:tabs") return;
      if (String(data.slug || "") !== state.slug) return;
      var frontId = String(data.front || "").padStart(2, "0");
      if (!FRONTS.some(function (front) { return front.id === frontId; })) return;
      var frontChanged = frontId !== state.front;
      state.front = frontId;
      state.tabs = Array.isArray(data.tabs) ? data.tabs : [];
      state.screen = Math.max(0, Math.min(state.tabs.length - 1, Number(data.active) || 0));
      if (frontChanged) renderFronts();
      renderScreens();
      syncUrl();
      hideLoading();
    });
  }

  async function boot() {
    renderFronts();
    bind();
    if (el.draftBadge) el.draftBadge.hidden = !state.draft;
    showLoading("Carregando clientes…");

    var tenants = await loadIndex();
    if (tenants) {
      state.tenants = tenants;
    } else if (state.slug) {
      state.tenants = [{ slug: state.slug, name: state.slug }];
    }

    if (!state.slug) {
      var first = state.tenants.find(function (tenant) { return tenant.status !== "draft"; }) || state.tenants[0];
      if (first) state.slug = first.slug;
    }

    if (!state.slug) {
      showLoading("Abra a demonstração pelo link de um cliente.");
      if (el.loadingText) el.loadingText.textContent = "Nenhum cliente publicado. Crie o primeiro no Studio.";
      return;
    }

    renderTenants();
    var tenant = currentTenant();
    state.name = draftName(state.slug) || (tenant ? tenant.name || tenant.slug : state.slug);
    document.title = state.name + " — Demonstração iMoview";
    syncUrl();
    loadViewer();
    prefetchFronts();
  }

  boot();
})();
