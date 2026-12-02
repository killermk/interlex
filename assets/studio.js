/* iMoview Studio — editor de clientes white-label.
   Login por token fine-grained, leitura/gravação no GitHub e prévia local. */
(function () {
  "use strict";

  var REPO = "killermk/interlex-demos";
  var API = "https://api.github.com/repos/" + REPO;
  var TOKEN_KEY = "interlex:studio:token";
  var DRAFT_PREFIX = "interlex:draft:";
  var PUBLISHED_BASE = "https://killermk.github.io/interlex/";
  var isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)
    || window.location.protocol === "file:";
  var siteBase = isLocal ? PUBLISHED_BASE : new URL("./", window.location.href).toString();

  var state = {
    token: "",
    tenants: [],
    cache: {},
    unsaved: {},
    starter: undefined,
    slug: "",
    current: null,
    dirty: false,
    saving: false,
    creating: false,
    slugEdited: false,
    mapTimer: null,
    draftTimer: null,
    toastTimer: null,
  };

  function $(id) { return document.getElementById(id); }
  function clean(value) { return String(value == null ? "" : value).replace(/\s+/g, " ").trim(); }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function pad(value) { return String(value).padStart(2, "0"); }
  function initials(name) { return window.InterlexTenant.initials(name); }

  function getPath(object, path) {
    return path.split(".").reduce(function (acc, key) {
      return acc && acc[key] != null ? acc[key] : "";
    }, object);
  }

  function setPath(object, path, value) {
    var keys = path.split(".");
    var target = object;
    keys.slice(0, -1).forEach(function (key) {
      if (!target[key] || typeof target[key] !== "object") target[key] = {};
      target = target[key];
    });
    target[keys[keys.length - 1]] = value;
  }

  function slugify(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
  }

  function formatDate(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    try {
      return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(date);
    } catch (error) {
      return date.toLocaleString();
    }
  }

  function toast(message, isError) {
    var el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    el.classList.toggle("st-toast--error", Boolean(isError));
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(function () { el.hidden = true; }, 4200);
  }

  function showError(message) {
    var el = $("login-error");
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
  }

  /* ---------- GitHub ---------- */

  function headers() {
    return {
      Authorization: "Bearer " + state.token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
  }

  async function api(path, options) {
    var settings = options || {};
    var response = await fetch(API + path, {
      method: settings.method || "GET",
      headers: Object.assign({ "Content-Type": "application/json" }, headers()),
      body: settings.body,
      cache: "no-store",
    });
    var data = null;
    if (response.status !== 204) {
      try { data = await response.json(); } catch (error) { data = null; }
    }
    if (!response.ok) {
      var detail = data && data.message ? data.message : "HTTP " + response.status;
      var friendly = detail;
      if (response.status === 401) friendly = "Token inválido ou expirado. Gere outro no GitHub.";
      else if (response.status === 403) friendly = "O token não tem permissão de escrita neste repositório.";
      else if (response.status === 404) friendly = "Arquivo ou repositório não encontrado.";
      else if (response.status === 409 || response.status === 422) friendly = "O arquivo mudou no GitHub. Tente salvar de novo.";
      var error = new Error(friendly + (friendly !== detail ? " (" + detail + ")" : ""));
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function getFile(path) {
    try {
      return await api("/contents/" + path);
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  function encodeBase64(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }

  function decodeBase64(text) {
    var binary = atob(String(text || "").replace(/\s+/g, ""));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }

  async function putFile(path, text, message) {
    var existing = await getFile(path);
    var body = {
      message: message,
      content: encodeBase64(text),
      branch: "main",
    };
    if (existing && existing.sha) body.sha = existing.sha;
    try {
      return await api("/contents/" + path, { method: "PUT", body: JSON.stringify(body) });
    } catch (error) {
      if (error.status !== 409 && error.status !== 422) throw error;
      existing = await getFile(path);
      if (!existing || !existing.sha) throw error;
      body.sha = existing.sha;
      return api("/contents/" + path, { method: "PUT", body: JSON.stringify(body) });
    }
  }

  async function loadIndex() {
    var file = await getFile("tenants/index.json");
    if (!file) return { tenants: [] };
    try {
      var parsed = JSON.parse(decodeBase64(file.content));
      return parsed && Array.isArray(parsed.tenants) ? parsed : { tenants: [] };
    } catch (error) {
      throw new Error("O índice de clientes está inválido.");
    }
  }

  async function getTenant(slug) {
    var file = await getFile("tenants/" + slug + ".json");
    if (!file) throw new Error('Cliente "' + slug + '" não encontrado no repositório.');
    try {
      return JSON.parse(decodeBase64(file.content));
    } catch (error) {
      throw new Error("O JSON do cliente está inválido.");
    }
  }

  async function updateIndex(tenant) {
    var file = await getFile("tenants/index.json");
    var index = file ? JSON.parse(decodeBase64(file.content)) : { schemaVersion: 1, updatedAt: "", tenants: [] };
    if (!Array.isArray(index.tenants)) index.tenants = [];
    var entry = {
      slug: tenant.slug,
      name: tenant.brand && tenant.brand.name ? tenant.brand.name : tenant.slug,
      city: tenant.address && tenant.address.city ? tenant.address.city : "",
      vertical: tenant.vertical || "imobiliaria",
      status: tenant.status || "draft",
    };
    var position = index.tenants.findIndex(function (item) { return item.slug === entry.slug; });
    if (position >= 0) index.tenants[position] = Object.assign({}, index.tenants[position], entry);
    else index.tenants.push(entry);
    index.tenants.sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"); });
    index.updatedAt = new Date().toISOString();

    var body = {
      message: "Atualiza índice de clientes",
      content: encodeBase64(JSON.stringify(index, null, 2) + "\n"),
      branch: "main",
    };
    if (file && file.sha) body.sha = file.sha;
    try {
      await api("/contents/tenants/index.json", { method: "PUT", body: JSON.stringify(body) });
    } catch (error) {
      if (error.status !== 409 && error.status !== 422) throw error;
      file = await getFile("tenants/index.json");
      if (!file || !file.sha) throw error;
      body.sha = file.sha;
      await api("/contents/tenants/index.json", { method: "PUT", body: JSON.stringify(body) });
    }
  }

  /* ---------- Modelo ---------- */

  function blankTenant(name, slug, city, stateAbbr) {
    var brandName = clean(name) || "Novo cliente";
    return {
      schemaVersion: 1,
      slug: slug,
      vertical: "imobiliaria",
      status: "draft",
      updatedAt: new Date().toISOString(),
      brand: {
        name: brandName,
        legalName: brandName,
        tagline: "",
        monogram: initials(brandName),
        accent: "#8a6a3f",
        creci: "",
        cnpj: "",
        founded: "",
        about: "",
      },
      contact: { phone: "", whatsapp: "", email: "", instagram: "", hours: "" },
      address: {
        zip: "",
        street: "",
        number: "",
        complement: "",
        district: "",
        city: city || "",
        state: stateAbbr || "",
        reference: "",
        lat: null,
        lng: null,
        zoom: 15,
      },
      coverage: { radius: "", neighborhoods: [] },
      properties: [],
      team: [],
      stats: [],
      content: {
        heroTitle: "",
        heroText: "",
        locationHeadline: "",
        about: "",
        differentials: [],
        testimonials: [],
      },
      seo: {
        title: brandName + (city ? " — " + city : ""),
        description: "",
      },
      demo: { badge: true },
    };
  }

  function normalizeTenant(tenant) {
    var defaults = blankTenant(
      tenant && tenant.brand ? tenant.brand.name : "",
      tenant && tenant.slug ? tenant.slug : "",
      tenant && tenant.address ? tenant.address.city : "",
      tenant && tenant.address ? tenant.address.state : ""
    );
    var merged = Object.assign({}, defaults, tenant || {});
    merged.brand = Object.assign({}, defaults.brand, tenant && tenant.brand ? tenant.brand : {});
    merged.contact = Object.assign({}, defaults.contact, tenant && tenant.contact ? tenant.contact : {});
    merged.address = Object.assign({}, defaults.address, tenant && tenant.address ? tenant.address : {});
    merged.coverage = Object.assign({}, defaults.coverage, tenant && tenant.coverage ? tenant.coverage : {});
    merged.content = Object.assign({}, defaults.content, tenant && tenant.content ? tenant.content : {});
    merged.seo = Object.assign({}, defaults.seo, tenant && tenant.seo ? tenant.seo : {});
    merged.demo = Object.assign({}, defaults.demo, tenant && tenant.demo ? tenant.demo : {});
    if (!Array.isArray(merged.coverage.neighborhoods)) merged.coverage.neighborhoods = [];
    if (!Array.isArray(merged.properties)) merged.properties = [];
    if (!Array.isArray(merged.content.differentials)) merged.content.differentials = [];
    return merged;
  }

  async function ensureStarter() {
    if (state.starter !== undefined) return state.starter;
    try {
      state.starter = normalizeTenant(await getTenant("iterlex"));
    } catch (error) {
      state.starter = null;
    }
    return state.starter;
  }

  function starterTenant(name, slug, city, stateAbbr, starter) {
    var tenant = normalizeTenant(clone(starter));
    tenant.slug = slug;
    tenant.status = "draft";
    tenant.updatedAt = new Date().toISOString();
    tenant.brand = Object.assign({}, starter.brand, {
      name: name,
      legalName: name,
      tagline: "",
      monogram: initials(name),
      about: "",
      creci: "",
      cnpj: "",
      founded: "",
    });
    tenant.contact = { phone: "", whatsapp: "", email: "", instagram: "", hours: "" };
    tenant.address = Object.assign({}, starter.address, {
      zip: "",
      street: "",
      number: "",
      complement: "",
      district: "",
      city: city || starter.address.city || "",
      state: stateAbbr || starter.address.state || "",
      reference: "",
      lat: null,
      lng: null,
      zoom: 15,
    });
    tenant.content = Object.assign({}, starter.content, {
      heroTitle: "",
      heroText: "",
      locationHeadline: "",
      about: "",
    });
    tenant.seo = {
      title: name + (tenant.address.city ? " — " + tenant.address.city : ""),
      description: "",
    };
    tenant.demo = { badge: true };
    return tenant;
  }

  /* ---------- Lista de clientes ---------- */

  function statusLabel(status) {
    return status === "published" ? "Publicado" : "Rascunho";
  }

  function renderList(query) {
    var list = $("tenant-list");
    var search = clean(query || ($("search") ? $("search").value : "")).toLowerCase();
    list.replaceChildren();

    var items = state.tenants.filter(function (tenant) {
      if (!search) return true;
      return [tenant.name, tenant.slug, tenant.city].join(" ").toLowerCase().indexOf(search) >= 0;
    });

    if (!items.length) {
      var empty = document.createElement("p");
      empty.className = "st-empty";
      empty.textContent = state.tenants.length
        ? "Nenhum cliente encontrado para esta busca."
        : "Nenhum cliente ainda. Use Novo para criar o primeiro.";
      list.append(empty);
    }

    items.forEach(function (tenant) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "st-item";
      button.setAttribute("aria-current", tenant.slug === state.slug ? "true" : "false");

      var mark = document.createElement("span");
      mark.className = "st-item__mark";
      mark.textContent = initials(tenant.name || tenant.slug);

      var copy = document.createElement("span");
      copy.className = "st-item__copy";
      var strong = document.createElement("strong");
      strong.textContent = tenant.name || tenant.slug;
      var small = document.createElement("small");
      small.textContent = [tenant.city, statusLabel(tenant.status)].filter(Boolean).join(" · ");
      copy.append(strong, small);

      var dot = document.createElement("span");
      dot.className = "st-item__status" + (tenant.status === "published" ? " st-item__status--published" : "");

      button.append(mark, copy, dot);
      button.addEventListener("click", function () { selectTenant(tenant.slug); });
      list.append(button);
    });

    $("tenant-count").textContent = String(state.tenants.length);
    renderMobileSelect();
    updateDirty();
  }

  function renderMobileSelect() {
    var select = $("tenant-mobile");
    select.replaceChildren();
    state.tenants.forEach(function (tenant) {
      var option = document.createElement("option");
      option.value = tenant.slug;
      option.textContent = (tenant.name || tenant.slug) + (tenant.status === "draft" ? " · rascunho" : "");
      select.append(option);
    });
    if (state.slug) select.value = state.slug;
    select.disabled = !state.tenants.length;
  }

  function syncUrl(slug) {
    try {
      var url = new URL(window.location.href);
      if (slug) url.searchParams.set("tenant", slug);
      else url.searchParams.delete("tenant");
      window.history.replaceState(null, "", url);
    } catch (error) {
      /* histórico indisponível */
    }
  }

  /* ---------- Editor ---------- */

  function updateColorLabels() {
    document.querySelectorAll("[data-color-label]").forEach(function (label) {
      var input = document.querySelector('input[data-path="' + label.dataset.colorLabel + '"]');
      if (input) label.textContent = input.value;
    });
  }

  function fillForm(tenant) {
    var form = $("tenant-form");
    form.querySelectorAll("[data-path]").forEach(function (input) {
      var value = getPath(tenant, input.dataset.path);
      if (input.type === "checkbox") input.checked = Boolean(value);
      else if (input.dataset.format === "lines") input.value = Array.isArray(value) ? value.join("\n") : (value || "");
      else input.value = value == null ? "" : value;
    });
    renderNeighborhoods(tenant.coverage.neighborhoods || []);
    renderProperties(tenant.properties || []);
    updateColorLabels();
    updateMapPreview();
    form.hidden = false;
    state.dirty = false;
    updateEditorHead();
    updateDirty();
  }

  function showEmptyEditor() {
    state.slug = "";
    state.current = null;
    $("editor-name").textContent = "Nenhum cliente";
    $("editor-meta").textContent = "Crie o primeiro cliente para começar.";
    $("tenant-form").hidden = true;
    $("status-badge").textContent = "—";
    $("status-badge").className = "st-badge";
    $("publish-tenant").textContent = "Publicar";
    $("public-link").value = "";
    updateDirty();
  }

  function updateEditorHead() {
    if (!state.current) return;
    var name = clean($("tenant-form").querySelector('[data-path="brand.name"]').value) || "Sem nome";
    var city = clean($("tenant-form").querySelector('[data-path="address.city"]').value);
    var uf = clean($("tenant-form").querySelector('[data-path="address.state"]').value);
    var status = $("tenant-form").querySelector('[data-path="status"]').value;
    var updated = state.dirty ? "alterações não salvas" : formatDate(state.current.updatedAt);

    $("editor-name").textContent = name;
    $("editor-meta").textContent = [
      [city, uf].filter(Boolean).join(" · "),
      statusLabel(status),
      updated,
    ].filter(Boolean).join(" — ");

    var badge = $("status-badge");
    badge.textContent = statusLabel(status);
    badge.className = "st-badge" + (status === "published" ? " st-badge--published" : "");
    $("publish-tenant").textContent = status === "published" ? "Despublicar" : "Publicar";

    var publicUrl = state.slug ? siteBase + "demo.html?tenant=" + encodeURIComponent(state.slug) : "";
    $("public-link").value = publicUrl;
    $("open-demo").href = currentDemoUrl();
  }

  function updateDirty() {
    var hasCurrent = Boolean(state.current);
    var draftPreview = Boolean(hasCurrent && (state.dirty || state.unsaved[state.slug]));
    $("dirty-badge").hidden = !state.dirty;
    $("save-tenant").disabled = state.saving || !hasCurrent;
    $("save-bottom").disabled = state.saving || !hasCurrent;
    $("duplicate-tenant").disabled = !hasCurrent;
    $("publish-tenant").disabled = !hasCurrent || state.saving;
    $("share-tenant").disabled = !hasCurrent;
    $("copy-public-link").disabled = !hasCurrent;
    $("open-demo").classList.toggle("is-disabled", !hasCurrent);
    $("open-demo").setAttribute("aria-disabled", hasCurrent ? "false" : "true");
    $("open-demo").textContent = draftPreview ? "Abrir prévia" : "Abrir demo";
    $("save-tenant").textContent = state.saving ? "Salvando…" : "Salvar";
    $("save-bottom").textContent = state.saving ? "Salvando…" : "Salvar cliente";
  }

  function currentDemoUrl() {
    if (!state.slug) return "#";
    var draftPreview = state.dirty || state.unsaved[state.slug];
    return (isLocal ? "demo.html" : siteBase + "demo.html")
      + "?tenant=" + encodeURIComponent(state.slug)
      + (draftPreview ? "&draft=1" : "");
  }

  function storeDraftNow() {
    if (!state.current || !state.slug) return;
    window.clearTimeout(state.draftTimer);
    try {
      window.localStorage.setItem(DRAFT_PREFIX + state.slug, JSON.stringify(collectForm()));
    } catch (error) {
      /* sem localStorage */
    }
  }

  function scheduleDraft() {
    if (!state.current || !state.slug) return;
    window.clearTimeout(state.draftTimer);
    state.draftTimer = window.setTimeout(storeDraftNow, 500);
  }

  function markDirty() {
    if (!state.current || state.saving) return;
    if (!state.dirty) {
      state.dirty = true;
      updateEditorHead();
    }
    updateDirty();
    scheduleDraft();
  }

  function discardCurrent() {
    if (state.slug && state.unsaved[state.slug]) {
      delete state.unsaved[state.slug];
      delete state.cache[state.slug];
      state.tenants = state.tenants.filter(function (tenant) { return tenant.slug !== state.slug; });
    }
    if (state.slug) {
      try { window.localStorage.removeItem(DRAFT_PREFIX + state.slug); } catch (error) { /* sem localStorage */ }
    }
    state.dirty = false;
  }

  async function selectTenant(slug, options) {
    var settings = options || {};
    if (slug === "interlex") slug = "iterlex";
    if (!slug || (slug === state.slug && !settings.force)) return;

    if (state.dirty && !settings.force) {
      if (!window.confirm("Há alterações não salvas neste cliente. Descartar e abrir outro?")) {
        renderList();
        return;
      }
      discardCurrent();
    }

    var tenant = state.cache[slug];
    if (!tenant) {
      $("editor-name").textContent = "Carregando…";
      $("editor-meta").textContent = "Buscando " + slug + " no GitHub.";
      try {
        tenant = normalizeTenant(await getTenant(slug));
      } catch (error) {
        toast(error.message, true);
        showEmptyEditor();
        return;
      }
      state.cache[slug] = tenant;
    }

    state.slug = slug;
    state.current = tenant;
    state.dirty = false;
    if (!state.tenants.some(function (item) { return item.slug === slug; })) {
      state.tenants.push({
        slug: slug,
        name: tenant.brand && tenant.brand.name ? tenant.brand.name : slug,
        city: tenant.address && tenant.address.city ? tenant.address.city : "",
        vertical: tenant.vertical || "imobiliaria",
        status: tenant.status || "draft",
      });
      state.tenants.sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"); });
    }
    fillForm(tenant);
    renderList();
    syncUrl(slug);
  }

  /* ---------- Bairros ---------- */

  function neighborhoodRow(item) {
    var template = $("neighborhood-template");
    var row = template.content.firstElementChild.cloneNode(true);
    row.querySelector('[data-nh="name"]').value = item.name || "";
    row.querySelector('[data-nh="note"]').value = item.note || "";
    row.querySelector('[data-nh="highlight"]').checked = Boolean(item.highlight);
    row.querySelector("[data-remove-nh]").addEventListener("click", function () {
      var list = collectNeighborhoods();
      var index = Array.prototype.indexOf.call($("neighborhoods").children, row);
      list.splice(index, 1);
      renderNeighborhoods(list);
      markDirty();
    });
    return row;
  }

  function renderNeighborhoods(list) {
    var container = $("neighborhoods");
    container.replaceChildren();
    list.forEach(function (item) { container.append(neighborhoodRow(item)); });
  }

  function collectNeighborhoods() {
    return Array.prototype.map.call($("neighborhoods").querySelectorAll(".st-nh"), function (row) {
      return {
        name: clean(row.querySelector('[data-nh="name"]').value),
        note: clean(row.querySelector('[data-nh="note"]').value),
        highlight: row.querySelector('[data-nh="highlight"]').checked,
      };
    }).filter(function (item) { return item.name; });
  }

  /* ---------- Imóveis ---------- */

  function nextPropertyId() {
    var max = 0;
    ($("properties").querySelectorAll(".st-prop") || []).forEach(function (details) {
      var match = String(details.dataset.id || "").match(/(\d+)/);
      if (match) max = Math.max(max, Number(match[1]));
    });
    return "p" + (max + 1);
  }

  function setSelect(select, value) {
    var found = Array.prototype.some.call(select.options, function (option) { return option.value === value; });
    if (value && !found) {
      var option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.append(option);
    }
    select.value = value || select.options[0].value;
  }

  function propertyRow(property, index, open) {
    var template = $("property-template");
    var details = template.content.firstElementChild.cloneNode(true);
    details.dataset.id = property.id || "p" + (index + 1);
    details.open = Boolean(open);

    var fields = details.querySelectorAll("[data-prop]");
    fields.forEach(function (input) {
      var key = input.dataset.prop;
      var value = property[key];
      if (input.tagName === "SELECT") setSelect(input, value);
      else if (input.type === "checkbox") input.checked = Boolean(value);
      else input.value = value == null ? "" : value;
    });

    var number = details.querySelector(".st-prop__num");
    number.textContent = pad(index + 1);
    var title = details.querySelector(".st-prop__title");
    title.textContent = clean(property.title) || "Imóvel sem título";
    var price = details.querySelector(".st-prop__price");
    price.textContent = clean(property.price);

    details.querySelector("[data-remove-prop]").addEventListener("click", function () {
      var list = collectProperties();
      var position = Array.prototype.indexOf.call($("properties").children, details);
      list.splice(position, 1);
      renderProperties(list);
      markDirty();
    });

    details.addEventListener("input", function () {
      title.textContent = clean(details.querySelector('[data-prop="title"]').value) || "Imóvel sem título";
      price.textContent = clean(details.querySelector('[data-prop="price"]').value);
    });

    return details;
  }

  function renderProperties(list, openLast) {
    var container = $("properties");
    container.replaceChildren();
    list.forEach(function (property, index) {
      var open = openLast ? index === list.length - 1 : index === 0;
      container.append(propertyRow(property, index, open));
    });
    if (openLast) {
      var last = container.lastElementChild;
      if (last) {
        last.open = true;
        last.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    }
  }

  function collectProperties() {
    var original = state.current && Array.isArray(state.current.properties) ? state.current.properties : [];
    return Array.prototype.map.call($("properties").querySelectorAll(".st-prop"), function (details, index) {
      var base = original.find(function (property) { return property.id === details.dataset.id; });
      var property = base ? clone(base) : {};
      property.id = details.dataset.id || "p" + (index + 1);
      details.querySelectorAll("[data-prop]").forEach(function (input) {
        var key = input.dataset.prop;
        var value;
        if (input.type === "checkbox") value = input.checked;
        else if (input.type === "number") value = input.value === "" ? null : Number(input.value);
        else value = input.value.trim();
        property[key] = value;
      });
      return property;
    });
  }

  function addProperty() {
    var list = collectProperties();
    list.push({
      id: nextPropertyId(),
      title: "",
      type: "Casa",
      purpose: "Venda",
      neighborhood: "",
      street: "",
      price: "",
      priceNote: "",
      bedrooms: 0,
      bathrooms: 0,
      parking: 0,
      area: "",
      image: "",
      badge: "",
      code: "",
      description: "",
      featured: false,
    });
    renderProperties(list, true);
    markDirty();
  }

  /* ---------- Mapa ---------- */

  function updateMapPreview() {
    window.clearTimeout(state.mapTimer);
    state.mapTimer = window.setTimeout(function () {
      var form = $("tenant-form");
      var latValue = form.querySelector('[data-path="address.lat"]').value.trim();
      var lngValue = form.querySelector('[data-path="address.lng"]').value.trim();
      var address = {
        lat: latValue === "" ? NaN : Number(latValue),
        lng: lngValue === "" ? NaN : Number(lngValue),
        zoom: Number(form.querySelector('[data-path="address.zoom"]').value) || 15,
      };
      var frame = $("map-preview");
      var empty = $("map-empty");
      var src = window.InterlexTenant.mapEmbedUrl(address);
      if (src) {
        frame.src = src;
        frame.hidden = false;
        empty.hidden = true;
      } else {
        frame.hidden = true;
        frame.removeAttribute("src");
        empty.hidden = false;
      }
      var query = [
        form.querySelector('[data-path="address.street"]').value,
        form.querySelector('[data-path="address.number"]').value,
        form.querySelector('[data-path="address.district"]').value,
        form.querySelector('[data-path="address.city"]').value,
        form.querySelector('[data-path="address.state"]').value,
      ].filter(Boolean).join(", ");
      $("map-link").href = "https://www.openstreetmap.org/search?query=" + encodeURIComponent(query || "Brasil");
    }, 280);
  }

  /* ---------- Salvar ---------- */

  function collectForm() {
    var form = $("tenant-form");
    var tenant = normalizeTenant(clone(state.current || blankTenant("", state.slug, "", "")));

    form.querySelectorAll("[data-path]").forEach(function (input) {
      var path = input.dataset.path;
      var value;
      if (input.type === "checkbox") value = input.checked;
      else if (input.dataset.format === "lines") {
        value = input.value.split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
      } else if (input.type === "number") {
        value = input.value === "" ? null : Number(input.value);
      } else if (path === "address.lat" || path === "address.lng" || path === "address.zoom") {
        value = input.value === "" ? null : Number(input.value);
      } else {
        value = input.value.trim();
      }
      setPath(tenant, path, value);
    });

    tenant.slug = state.slug;
    tenant.coverage.neighborhoods = collectNeighborhoods();
    tenant.properties = collectProperties();
    var oldName = state.current && state.current.brand ? state.current.brand.name : "";
    if (!tenant.seo.title || (oldName && tenant.seo.title.indexOf(oldName) === 0)) {
      tenant.seo.title = [tenant.brand.name, tenant.address.city].filter(Boolean).join(" — ");
    }
    tenant.updatedAt = new Date().toISOString();
    return tenant;
  }

  function validate(tenant) {
    if (!clean(tenant.brand.name)) {
      toast("Informe o nome do cliente.", true);
      $("tenant-form").querySelector('[data-path="brand.name"]').focus();
      return false;
    }
    if (!state.slug || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(state.slug)) {
      toast("O slug do cliente é inválido.", true);
      return false;
    }
    return true;
  }

  async function save() {
    if (!state.current || state.saving) return;
    var tenant = collectForm();
    if (!validate(tenant)) return;

    state.saving = true;
    updateDirty();
    try {
      await putFile(
        "tenants/" + state.slug + ".json",
        JSON.stringify(tenant, null, 2) + "\n",
        "Atualiza " + tenant.brand.name
      );

      var indexError = null;
      try {
        await updateIndex(tenant);
      } catch (error) {
        indexError = error;
      }

      state.current = tenant;
      state.cache[state.slug] = tenant;
      delete state.unsaved[state.slug];
      state.dirty = false;

      var entry = state.tenants.find(function (item) { return item.slug === state.slug; });
      var payload = {
        slug: state.slug,
        name: tenant.brand.name,
        city: tenant.address.city,
        vertical: tenant.vertical,
        status: tenant.status,
      };
      if (entry) Object.assign(entry, payload);
      else state.tenants.push(payload);
      state.tenants.sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"); });

      try { window.localStorage.removeItem(DRAFT_PREFIX + state.slug); } catch (error) { /* sem localStorage */ }
      try { window.localStorage.removeItem("imoview:tenant-cache:v1:" + state.slug); } catch (error) { /* sem localStorage */ }
      window.clearTimeout(state.draftTimer);

      fillForm(tenant);
      renderList();
      toast(indexError
        ? "Cliente salvo, mas o índice falhou: " + indexError.message
        : "Cliente salvo. A demonstração já mostra a versão nova.", Boolean(indexError));
    } catch (error) {
      toast(error.message, true);
    } finally {
      state.saving = false;
      updateDirty();
    }
  }

  /* ---------- Novo e duplicar ---------- */

  function uniqueSlug(base) {
    var slug = slugify(base) || "cliente";
    var candidate = slug;
    var count = 2;
    while (
      state.tenants.some(function (tenant) { return tenant.slug === candidate; })
      || state.cache[candidate]
    ) {
      candidate = slug + "-" + count;
      count += 1;
    }
    return candidate;
  }

  function openNewDialog() {
    if (state.dirty) {
      if (!window.confirm("Há alterações não salvas. Descartar e criar outro cliente?")) return;
      discardCurrent();
      showEmptyEditor();
      renderList();
    }
    state.slugEdited = false;
    $("new-name").value = "";
    $("new-slug").value = "";
    $("new-city").value = "";
    $("new-state").value = "";
    $("new-error").hidden = true;
    $("new-template").value = state.current ? "copy" : "blank";
    $("new-template").disabled = !state.current;
    $("new-dialog").showModal();
    $("new-name").focus();
  }

  async function createTenant(event) {
    event.preventDefault();
    if (state.creating) return;
    var name = clean($("new-name").value);
    var slug = clean($("new-slug").value).toLowerCase();
    var city = clean($("new-city").value);
    var uf = clean($("new-state").value).toUpperCase();
    var template = $("new-template").value;
    var error = $("new-error");

    if (!name) {
      error.textContent = "Informe o nome do cliente.";
      error.hidden = false;
      $("new-name").focus();
      return;
    }
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) {
      error.textContent = "Use letras minúsculas, números e hífen (2 a 41 caracteres).";
      error.hidden = false;
      $("new-slug").focus();
      return;
    }
    if (state.tenants.some(function (tenant) { return tenant.slug === slug; }) || state.cache[slug]) {
      error.textContent = "Já existe um cliente com este slug.";
      error.hidden = false;
      $("new-slug").focus();
      return;
    }

    var tenant;
    if (template === "copy" && state.current) {
      tenant = normalizeTenant(clone(collectForm()));
      tenant.slug = slug;
      tenant.status = "draft";
      tenant.updatedAt = new Date().toISOString();
      tenant.brand.name = name;
      tenant.brand.legalName = name;
      tenant.brand.monogram = initials(name);
      tenant.brand.tagline = "";
      tenant.address.city = city || tenant.address.city;
      tenant.address.state = uf || tenant.address.state;
      tenant.address.lat = null;
      tenant.address.lng = null;
      tenant.address.zoom = 15;
      tenant.seo.title = name + (tenant.address.city ? " — " + tenant.address.city : "");
      tenant.seo.description = "";
    } else {
      state.creating = true;
      var submit = $("new-form").querySelector('button[type="submit"]');
      var label = submit ? submit.textContent : "";
      if (submit) { submit.disabled = true; submit.textContent = "Criando…"; }
      try {
        var starter = await ensureStarter();
        tenant = starter
          ? starterTenant(name, slug, city, uf, starter)
          : blankTenant(name, slug, city, uf);
      } finally {
        state.creating = false;
        if (submit) { submit.disabled = false; submit.textContent = label; }
      }
    }

    state.tenants.push({ slug: slug, name: name, city: city, vertical: tenant.vertical, status: "draft" });
    state.tenants.sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"); });
    state.cache[slug] = tenant;
    state.unsaved[slug] = true;
    state.slug = slug;
    state.current = tenant;

    $("new-dialog").close();
    fillForm(tenant);
    state.dirty = true;
    storeDraftNow();
    renderList();
    updateEditorHead();
    updateDirty();
    syncUrl(slug);
    toast("Cliente criado. Revise os dados e toque em Salvar.");
  }

  function duplicateTenant() {
    if (!state.current) return;
    var source = normalizeTenant(collectForm());
    var base = state.slug + "-copia";
    var slug = uniqueSlug(base);
    var name = (source.brand.name || state.slug) + " (cópia)";

    var tenant = normalizeTenant(clone(source));
    tenant.slug = slug;
    tenant.status = "draft";
    tenant.updatedAt = new Date().toISOString();
    tenant.brand.name = name;
    tenant.brand.legalName = name;
    tenant.brand.monogram = initials(name);
    tenant.seo.title = name + (tenant.address.city ? " — " + tenant.address.city : "");
    tenant.seo.description = "";

    state.tenants.push({ slug: slug, name: name, city: tenant.address.city, vertical: tenant.vertical, status: "draft" });
    state.tenants.sort(function (a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"); });
    state.cache[slug] = tenant;
    state.unsaved[slug] = true;
    state.slug = slug;
    state.current = tenant;

    fillForm(tenant);
    state.dirty = true;
    storeDraftNow();
    renderList();
    updateEditorHead();
    updateDirty();
    syncUrl(slug);
    toast("Cópia criada como rascunho. Ajuste o nome e salve.");
  }

  async function togglePublish() {
    if (!state.current || state.saving) return;
    var select = $("tenant-form").querySelector('[data-path="status"]');
    select.value = select.value === "published" ? "draft" : "published";
    state.dirty = true;
    updateEditorHead();
    updateDirty();
    await save();
  }

  /* ---------- Compartilhar ---------- */

  function publicUrl() {
    return state.slug ? siteBase + "demo.html?tenant=" + encodeURIComponent(state.slug) : "";
  }

  function openShare() {
    if (!state.current) return;
    var url = publicUrl();
    var status = $("tenant-form").querySelector('[data-path="status"]').value;
    var unsaved = state.dirty || state.unsaved[state.slug];
    $("share-url").value = url;
    $("share-open").href = url;
    $("share-hint").textContent = unsaved
      ? "Há alterações não salvas. O link abre a última versão salva; use Abrir prévia para ver o rascunho."
      : status === "published"
        ? "O link abre a demonstração na frente 01. O QR code leva ao mesmo endereço."
        : "Este cliente está como rascunho. O link funciona, mas ele não aparece no seletor público até ser publicado.";
    $("share-qr").src = "https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=12&data=" + encodeURIComponent(url);
    $("share-dialog").showModal();
  }

  async function copyText(text, button) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Link copiado.");
    } catch (error) {
      toast("Selecione o endereço e copie manualmente.", true);
    }
    if (button) {
      var previous = button.textContent;
      button.textContent = "Copiado";
      window.setTimeout(function () { button.textContent = previous; }, 1600);
    }
  }

  /* ---------- Login e início ---------- */

  function showLogin(message) {
    $("login").hidden = false;
    $("app").hidden = true;
    $("top-actions").hidden = true;
    $("connection").hidden = true;
    showError(message || "");
  }

  function showApp() {
    $("login").hidden = true;
    $("app").hidden = false;
    $("top-actions").hidden = false;
    $("connection").hidden = false;
    $("connection-text").textContent = "Conectado · " + REPO;
    showError("");
  }

  async function loadAll() {
    var index = await loadIndex();
    state.tenants = (index.tenants || [])
      .filter(function (tenant) { return tenant && tenant.slug; })
      .map(function (tenant) {
        return {
          slug: tenant.slug,
          name: tenant.name || tenant.slug,
          city: tenant.city || "",
          vertical: tenant.vertical || "imobiliaria",
          status: tenant.status === "published" ? "published" : "draft",
        };
      });
    state.cache = {};
    state.unsaved = {};
    state.slug = "";
    state.current = null;
    state.dirty = false;
    renderList();

    var wanted = new URLSearchParams(window.location.search).get("tenant");
    if (!wanted) {
      var first = state.tenants.find(function (tenant) { return tenant.status === "published"; }) || state.tenants[0];
      wanted = first ? first.slug : "";
    }
    if (wanted) await selectTenant(wanted, { force: true });
    else showEmptyEditor();
  }

  async function connect(token) {
    state.token = clean(token);
    if (!state.token) {
      showLogin("Cole o token fine-grained para conectar.");
      return;
    }
    var button = $("connect");
    var previous = button.textContent;
    button.disabled = true;
    button.textContent = "Conectando…";
    try {
      await api("");
      try { window.localStorage.setItem(TOKEN_KEY, state.token); } catch (error) { /* sem localStorage */ }
      showApp();
      try {
        await loadAll();
      } catch (error) {
        toast(error.message, true);
        showEmptyEditor();
      }
    } catch (error) {
      state.token = "";
      try { window.localStorage.removeItem(TOKEN_KEY); } catch (storageError) { /* sem localStorage */ }
      showLogin(error.message);
    } finally {
      button.disabled = false;
      button.textContent = previous;
    }
  }

  /* ---------- Eventos ---------- */

  function bind() {
    $("login-form").addEventListener("submit", function (event) {
      event.preventDefault();
      connect($("token").value);
    });

    $("toggle-token").addEventListener("click", function () {
      var input = $("token");
      var showing = input.type === "text";
      input.type = showing ? "password" : "text";
      $("toggle-token").textContent = showing ? "Mostrar" : "Ocultar";
      $("toggle-token").setAttribute("aria-pressed", showing ? "false" : "true");
    });

    $("disconnect").addEventListener("click", function () {
      if (state.dirty && !window.confirm("Há alterações não salvas. Sair mesmo assim?")) return;
      try { window.localStorage.removeItem(TOKEN_KEY); } catch (error) { /* sem localStorage */ }
      state.token = "";
      state.dirty = false;
      showLogin("");
      $("token").value = "";
    });

    $("search").addEventListener("input", function () { renderList(); });

    $("reload").addEventListener("click", async function () {
      if (state.dirty && !window.confirm("Há alterações não salvas. Recarregar e descartar?")) return;
      state.dirty = false;
      try {
        await loadAll();
        toast("Clientes recarregados.");
      } catch (error) {
        toast(error.message, true);
      }
    });

    $("new-tenant").addEventListener("click", openNewDialog);
    $("duplicate-tenant").addEventListener("click", duplicateTenant);
    $("save-tenant").addEventListener("click", save);
    $("save-bottom").addEventListener("click", save);
    $("publish-tenant").addEventListener("click", togglePublish);
    $("share-tenant").addEventListener("click", openShare);
    $("share-close").addEventListener("click", function () { $("share-dialog").close(); });
    $("share-dialog").addEventListener("click", function (event) {
      if (event.target === $("share-dialog")) $("share-dialog").close();
    });
    $("share-copy").addEventListener("click", function () {
      copyText($("share-url").value, $("share-copy"));
    });
    $("copy-public-link").addEventListener("click", function () {
      copyText($("public-link").value, $("copy-public-link"));
    });
    $("open-demo").addEventListener("click", function (event) {
      if (!state.current) {
        event.preventDefault();
        return;
      }
      if (state.dirty || state.unsaved[state.slug]) storeDraftNow();
    });

    $("tenant-mobile").addEventListener("change", function () {
      selectTenant($("tenant-mobile").value);
    });

    $("add-neighborhood").addEventListener("click", function () {
      var list = collectNeighborhoods();
      list.push({ name: "", note: "", highlight: false });
      renderNeighborhoods(list);
      var rows = $("neighborhoods").querySelectorAll(".st-nh");
      var last = rows[rows.length - 1];
      if (last) last.querySelector('[data-nh="name"]').focus();
      markDirty();
    });

    $("add-property").addEventListener("click", addProperty);

    $("tenant-form").addEventListener("input", function (event) {
      markDirty();
      updateEditorHead();
      var path = event.target.dataset ? event.target.dataset.path : "";
      if (path && path.indexOf("address.") === 0) updateMapPreview();
      if (path === "brand.accent") updateColorLabels();
    });
    $("tenant-form").addEventListener("change", function (event) {
      markDirty();
      updateEditorHead();
      if (event.target.dataset && event.target.dataset.path === "status") {
        updateDirty();
      }
    });

    $("new-form").addEventListener("submit", createTenant);
    document.querySelectorAll("[data-close-new]").forEach(function (button) {
      button.addEventListener("click", function () { $("new-dialog").close(); });
    });
    $("new-dialog").addEventListener("click", function (event) {
      if (event.target === $("new-dialog")) $("new-dialog").close();
    });
    $("new-name").addEventListener("input", function () {
      if (!state.slugEdited) $("new-slug").value = slugify($("new-name").value);
    });
    $("new-slug").addEventListener("input", function () { state.slugEdited = true; });

    window.addEventListener("beforeunload", function (event) {
      if (!state.dirty) return;
      event.preventDefault();
      event.returnValue = "";
    });
  }

  async function boot() {
    bind();
    var saved = "";
    try { saved = window.localStorage.getItem(TOKEN_KEY) || ""; } catch (error) { saved = ""; }
    if (!saved) {
      showLogin("");
      return;
    }
    state.token = saved;
    var button = $("connect");
    button.disabled = true;
    button.textContent = "Verificando…";
    try {
      await api("");
      showApp();
      await loadAll();
    } catch (error) {
      if (error.status === 401) {
        state.token = "";
        try { window.localStorage.removeItem(TOKEN_KEY); } catch (storageError) { /* sem localStorage */ }
        showLogin("O token salvo expirou. Gere outro no GitHub.");
      } else {
        showLogin("Não foi possível falar com o GitHub agora: " + error.message);
      }
    } finally {
      button.disabled = false;
      button.textContent = "Conectar";
    }
  }

  boot();
})();
