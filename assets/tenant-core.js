/* iMoview Studio — núcleo de personalização white-label.
   Lê um tenant (JSON) e aplica os dados sobre as telas do dossiê.
   Nenhum dado de cliente fica no HTML: tudo vem do registro. */
(function () {
  "use strict";

  var RAW_BASE = "https://raw.githubusercontent.com/killermk/interlex-demos/main/tenants/";
  var LOCAL_BASE = "data/tenants/";
  var SLUG_ALIASES = { interlex: "iterlex" };
  var CACHE_PREFIX = "imoview:tenant-cache:v1:";
  var CACHE_TTL = 5 * 60 * 1000;

  function readCache(slug) {
    try {
      var raw = window.localStorage.getItem(CACHE_PREFIX + slug);
      if (!raw) return null;
      var entry = JSON.parse(raw);
      if (!entry || !entry.at || !entry.data) return null;
      if (Date.now() - Number(entry.at) > CACHE_TTL) return null;
      return entry.data;
    } catch (error) {
      return null;
    }
  }

  function writeCache(slug, data) {
    try {
      window.localStorage.setItem(CACHE_PREFIX + slug, JSON.stringify({ at: Date.now(), data: data }));
    } catch (error) {
      /* modo privado: segue sem cache */
    }
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  async function loadTenant(slug) {
    var clean = String(slug || "").trim();
    if (!clean) throw new Error("Informe o cliente.");
    var target = SLUG_ALIASES[clean] || clean;
    var params = new URLSearchParams(window.location.search);
    if (params.get("draft") === "1") {
      try {
        var draft = window.localStorage.getItem("interlex:draft:" + target);
        if (!draft && target !== clean) draft = window.localStorage.getItem("interlex:draft:" + clean);
        if (draft) return JSON.parse(draft);
      } catch (error) {
        /* prévia local indisponível */
      }
    }
    var cached = readCache(target);
    if (cached) return cached;
    var bust = "?v=" + Date.now();
    var sources = [
      RAW_BASE + encodeURIComponent(target) + ".json" + bust,
      LOCAL_BASE + encodeURIComponent(target) + ".json" + bust,
    ];
    var lastError = null;
    for (var i = 0; i < sources.length; i += 1) {
      try {
        var response = await fetch(sources[i], { cache: "no-store" });
        if (response.ok) {
          var data = await response.json();
          writeCache(target, data);
          return data;
        }
        lastError = new Error("HTTP " + response.status);
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error('Não foi possível carregar o cliente "' + clean + '". ' + (lastError ? lastError.message : ""));
  }

  function digits(value) {
    return String(value == null ? "" : value).replace(/\D/g, "");
  }

  function telHref(phone) {
    var d = digits(phone);
    if (!d) return "";
    return "tel:+" + (d.indexOf("55") === 0 ? d : "55" + d);
  }

  function fullAddress(address) {
    var a = address || {};
    return [a.street, a.number].filter(Boolean).join(", ");
  }

  function addressLine(address) {
    var a = address || {};
    var city = [a.city, a.state].filter(Boolean).join(" · ");
    return [fullAddress(a), a.district, city].filter(Boolean).join(" · ");
  }

  function mapEmbedUrl(address) {
    var a = address || {};
    var lat = Number(a.lat);
    var lng = Number(a.lng);
    if (!isFinite(lat) || !isFinite(lng)) return "";
    var zoom = Number(a.zoom) || 15;
    var delta = 0.065 / Math.pow(2, Math.max(0, zoom - 12));
    var bbox = [lng - delta, lat - delta * 0.62, lng + delta, lat + delta * 0.62]
      .map(function (n) { return n.toFixed(6); })
      .join("%2C");
    return "https://www.openstreetmap.org/export/embed.html?bbox=" + bbox +
      "&layer=mapnik&marker=" + lat + "%2C" + lng;
  }

  function initials(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
    var out = parts.map(function (part) { return part.charAt(0); }).join("").toUpperCase();
    return out || "IT";
  }

  function replacements(tenant) {
    var brand = tenant.brand || {};
    var address = tenant.address || {};
    var contact = tenant.contact || {};
    var coverage = tenant.coverage || {};
    var hoods = (coverage.neighborhoods || []).map(function (n) { return n && n.name; }).filter(Boolean);
    var city = address.city || "";
    var state = address.state || "";
    var radius = String(coverage.radius || "").trim();
    if (city && radius.toLowerCase().indexOf(city.toLowerCase()) === 0) {
      radius = radius.slice(city.length).replace(/^\s*(e|·|-|,)\s*/i, "").trim();
    }
    if (!radius) radius = "Vale do Paraíba";
    var hood0 = hoods[0] || address.district || "";
    var hood1 = hoods[1] || address.reference || "";
    var hood2 = hoods[2] || hood0;
    var hood3 = hoods[3] || hood0;
    var name = brand.name || "Iterlex";
    var upper = name.toUpperCase();
    var streetLine = fullAddress(address);
    var list = [
      ["Iterlex Imobiliária", name],
      ["Iterlex Imóveis", name],
      ["ITERLEX", upper],
      ["Iterlex", name],
      ["APARECIDA · VALE DO PARAÍBA", (city + " · " + radius).toUpperCase()],
      ["Aparecida · Vale do Paraíba", city + " · " + radius],
      ["Aparecida-SP", city && state ? city + "-" + state : city],
      ["Aparecida · SP", city && state ? city + " · " + state : city],
      ["Aparecida, SP", city && state ? city + ", " + state : city],
      ["APARECIDA", city.toUpperCase()],
      ["Aparecida", city],
      ["Vila Samaha", hood0],
      ["Ponte Alta", hood1],
      ["Santa Rita", hood2],
      ["Itaguaçu", hood3],
      ["Rua Deputado Oliveira Braga, 374", streetLine],
      ["Rua Deputado Oliveira Braga", address.street || ""],
      ["(12) 3105-7199", contact.phone || ""],
      ["12570-000", address.zip || ""],
      ["da Basílica Histórica", "do centro"],
      ["à Basílica Histórica", "ao centro"],
      ["Basílica Histórica", "Centro"],
      ["do Santuário Nacional", "do comércio"],
      ["Santuário Nacional", "Comércio"],
      ["do Morro do Cruzeiro", "do parque"],
      ["Morro do Cruzeiro", "Parque"],
      ["da Rodovia Dutra", "da rodovia"],
      ["Rodovia Dutra", "Rodovia"],
      ["VALE DO PARAÍBA", radius.toUpperCase()],
      ["Vale do Paraíba", radius],
    ];
    return list
      .filter(function (pair) { return pair[0] && pair[1] && pair[0] !== pair[1]; })
      .sort(function (a, b) { return b[0].length - a[0].length; });
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function replacer(list) {
    if (!list.length) return null;
    var lookup = {};
    list.forEach(function (pair) { lookup[pair[0]] = pair[1]; });
    var pattern = new RegExp(list.map(function (pair) { return escapeRegExp(pair[0]); }).join("|"), "g");
    return function (value) {
      return String(value).replace(pattern, function (match) { return lookup[match]; });
    };
  }

  function walkText(root, list) {
    var replace = replacer(list);
    if (!replace) return;
    var skip = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1, TITLE: 1 };
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var parent = node.parentElement;
        if (!parent || skip[parent.tagName] || parent.closest("[data-tenant-ignore]")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var value = replace(node.nodeValue);
      if (value !== node.nodeValue) node.nodeValue = value;
    });
  }

  function walkAttrs(root, list) {
    var replace = replacer(list);
    if (!replace) return;
    var attrs = ["title", "aria-label", "alt", "placeholder", "content"];
    root.querySelectorAll("*").forEach(function (element) {
      attrs.forEach(function (attr) {
        var value = element.getAttribute(attr);
        if (!value) return;
        var next = replace(value);
        if (next !== value) element.setAttribute(attr, next);
      });
    });
  }

  function replaceLinks(root, tenant) {
    var contact = tenant.contact || {};
    var address = tenant.address || {};
    var phone = telHref(contact.phone);
    if (phone) {
      root.querySelectorAll('a[href^="tel:"]').forEach(function (link) { link.href = phone; });
    }
    if (contact.email) {
      root.querySelectorAll('a[href^="mailto:"]').forEach(function (link) { link.href = "mailto:" + contact.email; });
    }
    if (contact.whatsapp) {
      var wa = "https://wa.me/" + digits(contact.whatsapp);
      root.querySelectorAll('a[href*="wa.me"], a[href*="api.whatsapp.com"]').forEach(function (link) { link.href = wa; });
    }
    if (contact.instagram) {
      var handle = String(contact.instagram).replace(/^@/, "").replace(/^https?:\/\/instagram\.com\//, "").replace(/\/$/, "");
      root.querySelectorAll('a[href*="instagram.com"]').forEach(function (link) { link.href = "https://instagram.com/" + handle; });
    }
    var lat = Number(address.lat);
    var lng = Number(address.lng);
    if (isFinite(lat) && isFinite(lng)) {
      root.querySelectorAll('a[href*="openstreetmap.org"]').forEach(function (link) {
        if (link.href.indexOf("mlat=") === -1) return;
        var zoom = Number(address.zoom) || 15;
        link.href = "https://www.openstreetmap.org/?mlat=" + lat + "&mlon=" + lng + "#map=" + zoom + "/" + lat + "/" + lng;
      });
    }
  }

  function applyMap(root, tenant) {
    var src = mapEmbedUrl(tenant.address);
    if (!src) return;
    var brand = (tenant.brand && tenant.brand.name) || "Imobiliária";
    var label = [fullAddress(tenant.address), tenant.address && tenant.address.city].filter(Boolean).join(", ");
    root.querySelectorAll('iframe[src*="openstreetmap.org"]').forEach(function (frame) {
      frame.src = src;
      frame.title = "Mapa da " + brand + (label ? " em " + label : "");
    });
  }

  function applyMonograms(root, tenant) {
    var brand = tenant.brand || {};
    var monogram = brand.monogram || initials(brand.name);
    root.querySelectorAll(".rail__org__avatar").forEach(function (element) { element.textContent = monogram; });
    root.querySelectorAll(".rail__mark").forEach(function (element) { element.textContent = monogram.charAt(0); });
  }

  function setLastText(element, value) {
    if (!element) return;
    var nodes = Array.prototype.filter.call(element.childNodes, function (node) { return node.nodeType === 3; });
    if (nodes.length) nodes[nodes.length - 1].nodeValue = value;
    else element.appendChild(document.createTextNode(value));
  }

  function setText(root, selector, value) {
    if (value == null || value === "") return;
    var element = root.querySelector(selector);
    if (element) element.textContent = value;
  }

  function setPrice(element, price, small) {
    if (!element || !price) return;
    var first = null;
    for (var i = 0; i < element.childNodes.length; i += 1) {
      if (element.childNodes[i].nodeType === 3) { first = element.childNodes[i]; break; }
    }
    if (first) first.nodeValue = price;
    else element.insertBefore(document.createTextNode(price), element.firstChild);
    var caption = element.querySelector("small");
    if (caption && small) caption.textContent = small;
  }

  function applyHero(root, tenant) {
    var content = tenant.content || {};
    if (content.heroTitle) {
      root.querySelectorAll(".site-hero__copy .display, .site-hero__copy .was-h1, .m-hero__copy .was-h1, .m-site__head .was-h1").forEach(function (title) {
        title.textContent = content.heroTitle;
      });
    }
    if (content.heroText) {
      root.querySelectorAll(".site-hero__copy .lede, .m-hero__copy p:not(.eyebrow)").forEach(function (lede) {
        lede.textContent = content.heroText;
      });
    }
    if (content.locationHeadline) {
      root.querySelectorAll("#loc-title").forEach(function (location) {
        location.textContent = content.locationHeadline;
      });
    }
    if (content.about) {
      root.querySelectorAll(".about-city__text").forEach(function (about) {
        about.textContent = content.about;
      });
    }
  }

  function applyProperties(root, tenant) {
    var properties = tenant.properties || [];
    if (!properties.length) return;
    var city = (tenant.address && tenant.address.city) || "";
    var pick = function (index) { return properties[index % properties.length]; };

    root.querySelectorAll(".property-card").forEach(function (card, index) {
      var property = pick(index);
      setText(card, ".property-card__badge", property.badge || property.purpose || "");
      setLastText(card.querySelector(".property-card__loc"), [property.neighborhood, city].filter(Boolean).join(" · "));
      setText(card, ".property-card__title", property.title || "");
      var specs = card.querySelectorAll(".property-card__specs span");
      if (specs[0]) setLastText(specs[0], (property.bedrooms || 0) + " quartos");
      if (specs[1]) setLastText(specs[1], property.area || "");
      if (specs[2]) setLastText(specs[2], (property.parking || 0) + " vagas");
      setPrice(card.querySelector(".property-card__price"), property.price, property.purpose);
      var image = card.querySelector(".property-card__media img");
      if (image && property.image) { image.src = property.image; image.alt = property.title || ""; }
    });

    root.querySelectorAll(".result-card").forEach(function (card, index) {
      var property = pick(index);
      setLastText(card.querySelector(".result-card__eyebrow"), [property.neighborhood, property.street].filter(Boolean).join(" · "));
      setText(card, ".result-card h4", property.title || "");
      var specs = card.querySelectorAll(".result-card__specs span");
      if (specs[0]) setLastText(specs[0], (property.bedrooms || 0) + " quartos");
      if (specs[1]) setLastText(specs[1], (property.bathrooms || 0) + " banheiros");
      if (specs[2]) setLastText(specs[2], property.area || "");
      if (specs[3]) setLastText(specs[3], (property.parking || 0) + " vagas");
      setLastText(card.querySelector(".result-card__note"), property.description || "Documentação verificada");
      var price = card.querySelector(".result-card__price strong");
      if (price && property.price) price.textContent = property.price;
      var purpose = card.querySelector(".result-card__price small");
      if (purpose && property.purpose) purpose.textContent = property.purpose;
      var image = card.querySelector(".result-card__media img");
      if (image && property.image) { image.src = property.image; image.alt = property.title || ""; }
    });

    root.querySelectorAll(".m-card").forEach(function (card, index) {
      var property = pick(index);
      setText(card, ".m-card__loc", property.neighborhood || "");
      setText(card, ".m-card h5, .m-card .was-h3", property.title || "");
      setText(card, ".m-card__price", property.price || "");
      setText(card, ".m-card__specs", [
        (property.bedrooms || 0) + " quartos",
        property.area || "",
        (property.parking || 0) + " vagas",
      ].filter(Boolean).join(" · "));
      var image = card.querySelector("img");
      if (image && property.image) { image.src = property.image; image.alt = property.title || ""; }
    });

    root.querySelectorAll(".m-detail__body").forEach(function (detail) {
      var property = properties[0];
      setText(detail, ".was-h1", property.title || "");
      setLastText(detail.querySelector(".m-detail__addr"), [property.street, property.neighborhood].filter(Boolean).join(" · "));
      var price = detail.querySelector(".m-detail__price");
      if (price) {
        var text = Array.prototype.filter.call(price.childNodes, function (node) { return node.nodeType === 3; })[0];
        if (text) text.nodeValue = property.price || "";
        var note = price.querySelector("span");
        if (note && property.purpose) note.textContent = property.purpose;
      }
      var specs = detail.querySelectorAll(".m-specs b");
      if (specs[0]) specs[0].textContent = property.bedrooms || 0;
      if (specs[1]) specs[1].textContent = property.bathrooms || 0;
      if (specs[2]) specs[2].textContent = String(property.area || "").replace(/[^\d]/g, "");
      if (specs[3]) specs[3].textContent = property.parking || 0;
      var code = detail.querySelector(".badge--neutral");
      if (code && property.code) code.textContent = property.code;
      var description = detail.querySelector("p:not(.m-detail__addr):not(.m-detail__price)");
      if (description && property.description) description.textContent = property.description;
    });

    var detail = root.querySelector(".detail-summary");
    if (detail) {
      var first = properties[0];
      setText(detail, "h1, .was-h1", first.title || "");
      setLastText(detail.querySelector(".detail-summary__addr"), [first.street, first.neighborhood, city].filter(Boolean).join(" · "));
      var price = detail.querySelector(".detail-summary__price");
      if (price) {
        var strong = price.querySelector("strong");
        if (strong && first.price) strong.textContent = first.price;
        var note = price.querySelector("span");
        if (note) note.textContent = [first.purpose, first.priceNote].filter(Boolean).join(" · ");
      }
      var section = root.querySelector(".detail-section");
      if (section) {
        var paragraphs = section.querySelectorAll("p");
        if (paragraphs[0] && first.description) paragraphs[0].textContent = first.description;
      }
      var count = root.querySelector(".detail-gallery__count");
      if (count) {
        var photos = first.photos || (first.gallery && first.gallery.length) || 18;
        count.textContent = photos + " fotos";
      }
    }
  }

  function applyMeta(tenant) {
    var brand = tenant.brand || {};
    var seo = tenant.seo || {};
    document.title = seo.title || [brand.name, brand.tagline].filter(Boolean).join(" — ");
    var description = document.querySelector('meta[name="description"]');
    if (description && seo.description) description.setAttribute("content", seo.description);
  }

  function applyTenant(tenant, options) {
    var settings = options || {};
    var root = settings.root || document;
    var list = replacements(tenant);
    walkText(root, list);
    walkAttrs(root, list);
    replaceLinks(root, tenant);
    applyMap(root, tenant);
    applyMonograms(root, tenant);
    applyHero(root, tenant);
    applyProperties(root, tenant);
    applyMeta(tenant);
    if (tenant.brand && tenant.brand.accent) {
      document.documentElement.style.setProperty("--tenant-accent", tenant.brand.accent);
    }
    document.documentElement.classList.remove("tenant-loading");
    document.documentElement.classList.add("tenant-ready");
    return tenant;
  }

  function getCachedTenant(slug) {
    var clean = String(slug || "").trim();
    if (!clean) return null;
    return readCache(SLUG_ALIASES[clean] || clean);
  }

  window.InterlexTenant = {
    loadTenant: loadTenant,
    getCachedTenant: getCachedTenant,
    applyTenant: applyTenant,
    mapEmbedUrl: mapEmbedUrl,
    addressLine: addressLine,
    fullAddress: fullAddress,
    initials: initials,
    telHref: telHref,
    esc: esc,
  };
})();
