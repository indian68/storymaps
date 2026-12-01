/*
 * Interaktiver Atlas – Programmlogik
 * Inhalte kommen ausschließlich aus config/atlas-config.js.
 * Abhängigkeit: Leaflet 1.9 (vendor/leaflet).
 */
(function () {
  "use strict";

  var CFG = window.ATLAS_CONFIG;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var params = new URLSearchParams(location.search);
  var EDIT = params.get("edit") === "1";
  var COLORS = ["#c0272d", "#1f6fb2", "#2e8540", "#e07b00", "#1f2328"];
  // Trennzeichen im Direktlink (#region/blatt). Gelesen werden immer "/" und "--".
  var SEP = window.ATLAS_HASH_SEP || "/";
  function hashFor(region, sheet) { return region + (sheet ? SEP + sheet : ""); }

  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ohne Speicher weiter */ } }
  };

  var S = {
    region: null, sheet: null, map: null,
    pinLayers: {}, pinMarkers: [], activeCats: {},
    gridLayer: null, gridOn: true, gridCells: [],
    drawLayer: null, drawMode: null, drawOn: false, color: COLORS[0], temp: null,
    quiz: null
  };

  // ------------------------------------------------------------------ Helfer
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "html") n.innerHTML = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function isImage() { return S.sheet && S.sheet.type === "image"; }
  function isMap() { return S.sheet && (S.sheet.type === "image" || S.sheet.type === "tiles"); }
  function letters(i) { return String.fromCharCode(65 + i); }

  // Bildkoordinaten (x/y von links oben) <-> Leaflet (CRS.Simple: y nach oben)
  function pinLatLng(p) {
    if (isImage()) return L.latLng(S.sheet.height - p.y, p.x);
    return L.latLng(p.lat, p.lng);
  }
  function sheetBounds() {
    if (isImage()) return L.latLngBounds([0, 0], [S.sheet.height, S.sheet.width]);
    return L.latLngBounds(S.sheet.bounds);
  }

  // Strecken/Flächen in Metern
  function distance(a, b) {
    if (isImage()) return Math.hypot(a.lat - b.lat, a.lng - b.lng) * (S.sheet.metersPerPixel || 0);
    return S.map.distance(a, b);
  }
  function lineLength(lls) {
    var d = 0;
    for (var i = 1; i < lls.length; i++) d += distance(lls[i - 1], lls[i]);
    return d;
  }
  function polygonArea(lls) {
    if (lls.length < 3) return 0;
    var pts = lls.map(function (ll) {
      if (isImage()) { var m = S.sheet.metersPerPixel || 0; return [ll.lng * m, ll.lat * m]; }
      var p = L.CRS.EPSG3857.project(ll), k = Math.cos(ll.lat * Math.PI / 180);
      return [p.x * k, p.y * k];
    });
    var a = 0;
    for (var i = 0; i < pts.length; i++) {
      var j = (i + 1) % pts.length;
      a += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
    }
    return Math.abs(a / 2);
  }
  function canMeasure() { return !isImage() || !!S.sheet.metersPerPixel; }
  function fmtLen(m) { return m >= 1000 ? (m / 1000).toLocaleString("de-AT", { maximumFractionDigits: 1 }) + " km" : Math.round(m) + " m"; }
  function fmtArea(m2) { return m2 >= 1e6 ? (m2 / 1e6).toLocaleString("de-AT", { maximumFractionDigits: 1 }) + " km²" : Math.round(m2).toLocaleString("de-AT") + " m²"; }

  function hint(text, ms) {
    var h = $("#hint");
    if (!text) { h.hidden = true; return; }
    h.textContent = text; h.hidden = false;
    clearTimeout(hint._t);
    if (ms) hint._t = setTimeout(function () { h.hidden = true; }, ms);
  }

  // ------------------------------------------------------------------ Navigation
  function buildRegions() {
    var ul = $("#region-list");
    ul.innerHTML = "";
    CFG.regions.forEach(function (r) {
      ul.appendChild(el("li", {}, [el("a", { href: "#" + r.id, "data-region": r.id }, [r.name, r.description ? el("small", { text: r.description }) : null])]));
    });
  }

  function buildSheets() {
    var list = $("#sheet-list");
    list.innerHTML = "";
    S.region.sheets.forEach(function (sh) {
      list.appendChild(el("button", {
        class: "sheet", role: "tab", "data-sheet": sh.id, "aria-selected": "false",
        onclick: function () { location.hash = hashFor(S.region.id, sh.id); }
      }, [el("img", { src: sh.thumb || sh.src || "", alt: "", loading: "lazy" }), el("span", { text: sh.label })]));
    });
  }

  function route() {
    var parts = decodeURIComponent(location.hash.replace(/^#/, "")).split(/\/|--/);
    var region = CFG.regions.filter(function (r) { return r.id === parts[0]; })[0] || CFG.regions[0];
    var sheet = region.sheets.filter(function (s) { return s.id === parts[1]; })[0] || region.sheets[0];
    if (region !== S.region) {
      S.region = region;
      buildSheets();
      $$("#region-list a").forEach(function (a) { a.setAttribute("aria-current", String(a.dataset.region === region.id)); });
    }
    if (sheet !== S.sheet) loadSheet(sheet);
  }

  // ------------------------------------------------------------------ Kartenblatt laden
  function loadSheet(sheet) {
    stopQuiz();
    setDrawMode(null);
    closeLegend();
    if (S.map) { S.map.remove(); S.map = null; }
    S.sheet = sheet;
    S.pinLayers = {}; S.pinMarkers = []; S.gridLayer = null; S.drawLayer = null;
    $$(".sheet").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.sheet === sheet.id)); });
    $("#info").textContent = "";
    $("#search").value = ""; $("#search-results").hidden = true;

    var mapEl = $("#map"), pic = $("#picture");
    if (sheet.type === "picture") {
      mapEl.hidden = true; pic.hidden = false;
      setupPicture(sheet);
    } else {
      pic.hidden = true; mapEl.hidden = false;
      setupMap(sheet);
    }
    updateToolbar();
    buildLegend();
  }

  function setupMap(sheet) {
    var map;
    if (sheet.type === "image") {
      map = L.map("map", { crs: L.CRS.Simple, zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, minZoom: -6, attributionControl: true, maxBoundsViscosity: 0.9 });
      var b = L.latLngBounds([0, 0], [sheet.height, sheet.width]);
      L.imageOverlay(sheet.src, b, { attribution: sheet.attribution || "" }).addTo(map);
      map.fitBounds(b);
      var z = map.getZoom();
      map.setMinZoom(z);
      map.setMaxZoom(z + (sheet.extraZoomLevels || 3));
      map.setMaxBounds(b.pad(0.35));
      S.home = function () { map.fitBounds(b); };
    } else {
      map = L.map("map", { zoomControl: false, minZoom: sheet.minZoom || 3, maxZoom: sheet.maxZoom || 18, maxBoundsViscosity: 0.8 });
      var errors = 0, layer = L.tileLayer(sheet.url, { attribution: sheet.attribution, maxZoom: sheet.maxZoom || 18, subdomains: sheet.subdomains || "abc" }).addTo(map);
      if (sheet.fallbackUrl) {
        layer.on("tileerror", function () {
          if (++errors === 4) {
            map.removeLayer(layer);
            L.tileLayer(sheet.fallbackUrl, { attribution: sheet.fallbackAttribution, maxZoom: 19 }).addTo(map);
            hint("Ersatzkarte (OpenStreetMap) geladen.", 3000);
          }
        });
      }
      if (sheet.bounds) map.setMaxBounds(L.latLngBounds(sheet.bounds).pad(0.3));
      map.setView(sheet.center, sheet.zoom);
      S.home = function () { map.setView(sheet.center, sheet.zoom); };
    }
    map.attributionControl.setPrefix(false);
    S.map = map;
    S.baseMinZoom = map.getMinZoom();
    S.baseMaxBounds = map.options.maxBounds || null;

    if (sheet.grid) buildGrid(sheet.grid);
    buildPins();
    S.drawLayer = L.featureGroup().addTo(map);
    restoreDrawings();
    map.on("click", onMapClick);
    map.on("popupopen", function (e) {
      // Popup an die Kartenhöhe anpassen (scrollt bei langen Texten)
      var mh = Math.max(180, map.getSize().y - 170);
      if (e.popup.options.maxHeight !== mh) { e.popup.options.maxHeight = mh; e.popup.update(); }
    });
  }

  // ------------------------------------------------------------------ Bild mit Lupe
  function setupPicture(sheet) {
    var img = $("#picture-img"), lens = $("#lens"), box = $("#picture");
    img.src = sheet.src; img.alt = sheet.label;
    var factor = sheet.magnifier || 2.5;
    lens.style.backgroundImage = "url('" + sheet.src + "')";
    function move(e) {
      var pt = e.touches ? e.touches[0] : e;
      var r = img.getBoundingClientRect(), br = box.getBoundingClientRect();
      var x = pt.clientX - r.left, y = pt.clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) { lens.hidden = true; return; }
      lens.hidden = false;
      var lw = lens.offsetWidth / 2, lh = lens.offsetHeight / 2;
      lens.style.left = (pt.clientX - br.left - lw) + "px";
      lens.style.top = (pt.clientY - br.top - lh) + "px";
      lens.style.backgroundSize = (r.width * factor) + "px " + (r.height * factor) + "px";
      lens.style.backgroundPosition = (-(x * factor - lw)) + "px " + (-(y * factor - lh)) + "px";
      if (e.touches) e.preventDefault();
    }
    box.onmousemove = move;
    box.ontouchstart = move;
    box.ontouchmove = move;
    box.onmouseleave = box.ontouchend = function () { lens.hidden = true; };
    S.home = function () { lens.hidden = true; };
    hint("Fahre mit der Maus oder dem Finger über den Plan – die Lupe vergrößert.", 3500);
  }

  // ------------------------------------------------------------------ Planquadrate
  function buildGrid(g) {
    var b = sheetBounds(), layer = L.layerGroup();
    var south = b.getSouth(), north = b.getNorth(), west = b.getWest(), east = b.getEast();
    var dLat = (north - south) / g.rows, dLng = (east - west) / g.cols;
    S.gridCells = [];
    for (var r = 0; r < g.rows; r++) {
      for (var c = 0; c < g.cols; c++) {
        var cb = L.latLngBounds([north - (r + 1) * dLat, west + c * dLng], [north - r * dLat, west + (c + 1) * dLng]);
        var name = letters(c) + " " + (r + 1);
        var rect = L.rectangle(cb, { className: "grid-cell", color: "#555", weight: 1, opacity: 0.45, fill: true, fillColor: "#ffd400", fillOpacity: 0, bubblingMouseEvents: true });
        (function (rect, name) {
          rect.on("mouseover", function () { rect.setStyle({ fillOpacity: 0.22 }); $("#info").textContent = "Planquadrat " + name; });
          rect.on("mouseout", function () { rect.setStyle({ fillOpacity: 0 }); $("#info").textContent = ""; });
        })(rect, name);
        layer.addLayer(rect);
        S.gridCells.push({ name: name, bounds: cb, rect: rect });
      }
    }
    for (c = 0; c < g.cols; c++) {
      layer.addLayer(L.marker([north - dLat * 0.08, west + (c + 0.5) * dLng], { interactive: false, keyboard: false, icon: L.divIcon({ className: "grid-label", html: letters(c), iconSize: [20, 16] }) }));
    }
    for (c = 0; c < g.cols; c++) {
      layer.addLayer(L.marker([south + dLat * 0.08, west + (c + 0.5) * dLng], { interactive: false, keyboard: false, icon: L.divIcon({ className: "grid-label", html: letters(c), iconSize: [20, 16] }) }));
    }
    for (r = 0; r < g.rows; r++) {
      layer.addLayer(L.marker([north - (r + 0.5) * dLat, west + dLng * 0.06], { interactive: false, keyboard: false, icon: L.divIcon({ className: "grid-label", html: String(r + 1), iconSize: [20, 16] }) }));
    }
    S.gridLayer = layer;
    if (S.gridOn) layer.addTo(S.map);
  }

  function toggleGrid() {
    if (!S.gridLayer) return;
    S.gridOn = !S.map.hasLayer(S.gridLayer);
    if (S.gridOn) S.gridLayer.addTo(S.map); else S.map.removeLayer(S.gridLayer);
    updateToolbar();
  }

  // ------------------------------------------------------------------ Pins
  function pinIcon(p, extra) {
    var cat = CFG.categories[p.category] || { color: "#555" };
    var sym = (CFG.icons[p.icon] || {}).symbol || "";
    return L.divIcon({
      className: "pin" + (extra ? " " + extra : ""),
      html: '<div class="pin-body" style="background:' + cat.color + '"></div><div class="pin-sym">' + sym + "</div>",
      iconSize: [30, 30], iconAnchor: [15, 36], popupAnchor: [0, -34], tooltipAnchor: [14, -18]
    });
  }

  function pinsForSheet() {
    return (S.region.pins || []).filter(function (p) { return !p.sheets || p.sheets.indexOf(S.sheet.id) >= 0; });
  }

  function buildPins() {
    Object.keys(CFG.categories).forEach(function (k) {
      S.pinLayers[k] = L.layerGroup();
      if (S.activeCats[k] === undefined) S.activeCats[k] = CFG.pinsVisibleByDefault !== false;
    });
    pinsForSheet().forEach(function (p) {
      var m = L.marker(pinLatLng(p), { icon: pinIcon(p), title: p.name, riseOnHover: true });
      m.bindTooltip(p.name, { direction: "right" });
      m.bindPopup(function () { return popupContent(p); }, { maxWidth: 320, minWidth: 260, autoPanPaddingTopLeft: [20, 70], autoPanPaddingBottomRight: [20, 20] });
      m.pin = p;
      (S.pinLayers[p.category] || (S.pinLayers[p.category] = L.layerGroup())).addLayer(m);
      S.pinMarkers.push(m);
    });
    Object.keys(S.pinLayers).forEach(function (k) { if (S.activeCats[k]) S.pinLayers[k].addTo(S.map); });
    buildPinMenu();
  }

  function popupContent(p) {
    var cat = CFG.categories[p.category] || { color: "#555", label: "" };
    var icon = CFG.icons[p.icon] || {};
    var box = el("div", { class: "pop" }, [
      el("div", { class: "pop-head" }, [
        el("div", { class: "pop-badge", style: "background:" + cat.color, title: icon.label || "", text: icon.symbol || "•" }),
        el("div", {}, [el("div", { class: "pop-place", text: p.name + " · " + cat.label }), el("h3", { class: "pop-title", style: "color:" + cat.color, text: p.title || p.name })])
      ]),
      p.text ? el("p", { class: "pop-text", text: p.text }) : null
    ]);
    if (p.image) {
      box.appendChild(el("img", { class: "pop-img", src: p.image, alt: p.title || p.name, onclick: function () { openLightbox(p.image, (p.title || p.name) + (p.credit ? " – " + p.credit : "")); } }));
      if (p.credit) box.appendChild(el("div", { class: "pop-credit", text: p.credit }));
    }
    if (p.task) {
      var ans = el("div", { class: "pop-answer", text: p.task.answer, hidden: "" });
      var btn = el("button", { class: "btn btn-ghost", text: "Lösung anzeigen", onclick: function () { ans.hidden = !ans.hidden; btn.textContent = ans.hidden ? "Lösung anzeigen" : "Lösung verbergen"; } });
      box.appendChild(el("div", { class: "pop-task" }, [el("p", {}, [el("strong", { text: "Aufgabe: " }), p.task.question]), btn, ans]));
    }
    if (p.link) {
      box.appendChild(el("div", { class: "pop-actions" }, [el("button", { class: "btn", text: p.link.label || "Mehr", onclick: function () {
        location.hash = hashFor(p.link.region || S.region.id, p.link.sheet);
      } })]));
    }
    return box;
  }

  function buildPinMenu() {
    var menu = $("#pin-menu");
    menu.innerHTML = "";
    var present = {};
    pinsForSheet().forEach(function (p) { present[p.category] = true; });
    Object.keys(CFG.categories).filter(function (k) { return present[k]; }).forEach(function (k) {
      var c = CFG.categories[k];
      var cb = el("input", { type: "checkbox" });
      cb.checked = !!S.activeCats[k];
      cb.addEventListener("change", function () {
        S.activeCats[k] = cb.checked;
        if (cb.checked) S.pinLayers[k].addTo(S.map); else S.map.removeLayer(S.pinLayers[k]);
      });
      menu.appendChild(el("label", {}, [cb, el("span", { class: "pin-dot", style: "background:" + c.color }), c.label]));
    });
  }

  // ------------------------------------------------------------------ Legende
  function legendSymbol(it) {
    var s = '<svg viewBox="0 0 34 22" aria-hidden="true">';
    switch (it.type) {
      case "area": s += '<rect x="2" y="3" width="30" height="16" rx="2" fill="' + it.color + '" stroke="rgba(0,0,0,.25)"/>'; break;
      case "line": s += '<path d="M2 11h30" stroke="' + it.color + '" stroke-width="' + (it.width || 3) + '"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : "") + "/>"; break;
      case "road": s += '<path d="M2 11h30" stroke="#7a2e14" stroke-width="7"/><path d="M2 11h30" stroke="#f2c14e" stroke-width="4"/>'; break;
      case "rail": s += '<path d="M2 11h30" stroke="#222" stroke-width="5"/><path d="M2 11h30" stroke="#fff" stroke-width="2.5" stroke-dasharray="5 5"/>'; break;
      case "border": s += '<path d="M2 11h30" stroke="#7d1f24" stroke-width="2.5" stroke-dasharray="7 3 2 3"/>'; break;
      case "capital": s += '<rect x="10" y="4" width="14" height="14" fill="#c0272d" stroke="#fff" stroke-width="2"/><rect x="14.5" y="8.5" width="5" height="5" fill="#fff"/>'; break;
      case "town": s += '<circle cx="17" cy="11" r="6" fill="#222" stroke="#fff" stroke-width="2"/><circle cx="17" cy="11" r="2" fill="#fff"/>'; break;
      case "peak": s += '<path d="M17 4l7 13H10z" fill="#5a3b22"/>'; break;
      case "pin": s += '<g transform="translate(17 13) rotate(-45)"><path d="M-7 -7h7a7 7 0 010 14 7 7 0 01-7-7z" fill="' + it.color + '" stroke="#fff" stroke-width="1.5"/></g>'; break;
      default: return null;
    }
    return s + "</svg>";
  }

  function buildLegend() {
    var body = $("#legend-body");
    body.innerHTML = "";
    var items = (S.sheet.legend || []).slice();
    body.appendChild(el("h4", { text: S.sheet.label }));
    var ul = el("ul");
    items.forEach(function (it) {
      if (it.type === "note") { body.appendChild(el("p", { class: "note", text: it.label })); return; }
      var sym = legendSymbol(it);
      ul.appendChild(el("li", { html: (sym || "") + "<span></span>" }));
      ul.lastChild.querySelector("span").textContent = it.label;
    });
    if (ul.children.length) body.appendChild(ul);
    if (isMap() && pinsForSheet().length) {
      body.appendChild(el("h4", { text: "Pins" }));
      var ul2 = el("ul");
      Object.keys(CFG.categories).forEach(function (k) {
        var li = el("li", { html: legendSymbol({ type: "pin", color: CFG.categories[k].color }) + "<span></span>" });
        li.querySelector("span").textContent = CFG.categories[k].label;
        ul2.appendChild(li);
      });
      Object.keys(CFG.icons).forEach(function (k) {
        var li = el("li", { html: '<svg viewBox="0 0 34 22"><circle cx="17" cy="11" r="9" fill="#57606a"/><text x="17" y="15.5" text-anchor="middle" font-size="12" font-weight="800" fill="#fff" font-family="sans-serif"></text></svg><span></span>' });
        li.querySelector("text").textContent = CFG.icons[k].symbol;
        li.querySelector("span").textContent = CFG.icons[k].label;
        ul2.appendChild(li);
      });
      body.appendChild(ul2);
    }
    if (!items.length && !(isMap() && pinsForSheet().length)) body.appendChild(el("p", { class: "note", text: "Für dieses Kartenblatt ist keine Legende hinterlegt." }));
  }
  function openLegend() { $("#legend").classList.add("open"); $("#legend").setAttribute("aria-hidden", "false"); }
  function closeLegend() { $("#legend").classList.remove("open"); $("#legend").setAttribute("aria-hidden", "true"); }

  // ------------------------------------------------------------------ Suche
  function searchIndex(q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    var out = [];
    if (isMap()) {
      pinsForSheet().forEach(function (p) {
        if ((p.name + " " + (p.title || "")).toLowerCase().indexOf(q) >= 0) out.push({ label: p.name, sub: (CFG.categories[p.category] || {}).label, pin: p });
      });
      var gq = q.replace(/\s+/g, "");
      S.gridCells.forEach(function (c) {
        if (c.name.replace(/\s+/g, "").toLowerCase() === gq) out.push({ label: "Planquadrat " + c.name, sub: "Raster", cell: c });
      });
    }
    // Treffer auf anderen Kartenblättern/Regionen
    CFG.regions.forEach(function (r) {
      if (r === S.region) return;
      (r.pins || []).forEach(function (p) {
        if ((p.name + " " + (p.title || "")).toLowerCase().indexOf(q) >= 0) out.push({ label: p.name, sub: r.name, other: r, pin: p });
      });
    });
    return out.slice(0, 12);
  }

  function runSearch() {
    var res = searchIndex($("#search").value), ul = $("#search-results");
    ul.innerHTML = "";
    if (!$("#search").value.trim()) { ul.hidden = true; return; }
    if (!res.length) { ul.appendChild(el("li", { text: "Keine Treffer" })); ul.hidden = false; return; }
    res.forEach(function (r, i) {
      ul.appendChild(el("li", { class: i === 0 ? "sel" : "", onclick: function () { goTo(r); } }, [r.label, el("small", { text: r.sub || "" })]));
    });
    ul.hidden = false;
    runSearch.results = res;
  }

  function goTo(r) {
    $("#search-results").hidden = true;
    if (r.other) {
      location.hash = r.other.id;
      setTimeout(function () { goTo({ pin: r.pin }); }, 300);
      return;
    }
    if (r.cell) {
      S.map.flyToBounds(r.cell.bounds, { padding: [30, 30] });
      r.cell.rect.setStyle({ fillOpacity: 0.3 });
      setTimeout(function () { r.cell.rect.setStyle({ fillOpacity: 0 }); }, 1800);
      if (S.gridLayer && !S.map.hasLayer(S.gridLayer)) toggleGrid();
      return;
    }
    if (r.pin) {
      var m = S.pinMarkers.filter(function (mm) { return mm.pin === r.pin; })[0];
      if (!m) return;
      if (!S.activeCats[r.pin.category]) { S.activeCats[r.pin.category] = true; S.pinLayers[r.pin.category].addTo(S.map); buildPinMenu(); }
      S.map.flyTo(m.getLatLng(), Math.max(S.map.getZoom(), S.map.getMinZoom() + 1));
      S.map.once("moveend", function () { m.openPopup(); });
    }
  }

  // ------------------------------------------------------------------ Zeichnen & Messen
  var DRAW_HINTS = {
    point: "Klicke in die Karte, um einen Punkt zu setzen.",
    text: "Klicke in die Karte und gib eine Beschriftung ein.",
    line: "Klicke Punkt für Punkt. Doppelklick oder „Fertig“ beendet die Strecke.",
    area: "Klicke die Eckpunkte der Fläche. Doppelklick oder „Fertig“ schließt sie.",
    free: "Halte die Maustaste (oder den Finger) gedrückt und zeichne.",
    erase: "Klicke auf eine Zeichnung, um sie zu löschen."
  };

  function buildDrawbar() {
    var sw = $("#swatches");
    COLORS.forEach(function (c, i) {
      sw.appendChild(el("button", { class: "swatch" + (i === 0 ? " active" : ""), style: "background:" + c, "aria-label": "Farbe " + c, onclick: function () {
        S.color = c;
        $$(".swatch").forEach(function (s) { s.classList.toggle("active", s === this); }, this);
      } }));
    });
    $$("#drawbar .db").forEach(function (b) {
      b.addEventListener("click", function () {
        var t = b.dataset.tool;
        if (t === "clear") {
          // Bestätigung in der Seite statt confirm() (in eingebetteten Seiten oft blockiert)
          if (!S.drawLayer || !S.drawLayer.getLayers().length) { hint("Es gibt noch keine Zeichnungen.", 1800); return; }
          if (b.dataset.armed === "1") {
            S.drawLayer.clearLayers(); saveDrawings();
            clearTimeout(b._t); b.dataset.armed = ""; b.textContent = "Alles löschen"; b.classList.remove("armed");
            hint("Alle Zeichnungen gelöscht.", 1800);
          } else {
            b.dataset.armed = "1"; b.textContent = "Wirklich alles löschen?"; b.classList.add("armed");
            b._t = setTimeout(function () { b.dataset.armed = ""; b.textContent = "Alles löschen"; b.classList.remove("armed"); }, 4000);
          }
          return;
        }
        if (t === "finish") { finishShape(); return; }
        setDrawMode(S.drawMode === t ? null : t);
      });
    });
  }

  function setDrawMode(mode) {
    if (S.temp) finishShape(true);
    S.drawMode = mode;
    $$("#drawbar .db[data-tool]").forEach(function (b) { b.classList.toggle("active", b.dataset.tool === mode); });
    var viewer = $("#viewer");
    viewer.classList.toggle("drawing", !!mode && mode !== "erase");
    viewer.classList.toggle("erasing", mode === "erase");
    if (S.map) {
      if (mode) S.map.doubleClickZoom.disable(); else S.map.doubleClickZoom.enable();
      if (mode === "free") S.map.dragging.disable(); else S.map.dragging.enable();
      S.map.getContainer().style.cursor = mode && mode !== "erase" ? "crosshair" : "";
    }
    hint(mode ? DRAW_HINTS[mode] : null, mode ? 4000 : 0);
  }

  function styleFor(color) { return { color: color, weight: 4, opacity: 0.9, fillColor: color, fillOpacity: 0.18 }; }

  function addDrawItem(d) {
    var layer;
    if (d.t === "point") layer = L.circleMarker(d.ll[0], { radius: 7, color: "#fff", weight: 2, fillColor: d.c, fillOpacity: 1 });
    else if (d.t === "text") layer = L.marker(d.ll[0], { icon: L.divIcon({ className: "draw-label", html: "<span></span>", iconSize: [0, 0] }) });
    else if (d.t === "area") layer = L.polygon(d.ll, styleFor(d.c));
    else layer = L.polyline(d.ll, styleFor(d.c));
    layer.drawData = d;
    layer.on("add", function () {
      var e = layer.getElement ? layer.getElement() : null;
      if (e) { e.classList.add("draw-item"); if (d.t === "text") { e.querySelector("span").textContent = d.text; e.querySelector("span").style.color = d.c; } }
    });
    layer.on("click", function (ev) {
      if (S.drawMode === "erase") { L.DomEvent.stop(ev); S.drawLayer.removeLayer(layer); saveDrawings(); }
    });
    if ((d.t === "line" || d.t === "area") && canMeasure()) {
      var lls = d.ll.map(L.latLng);
      var txt = d.t === "line" ? fmtLen(lineLength(lls)) : fmtArea(polygonArea(lls));
      layer.bindTooltip(txt, { permanent: true, direction: "top", className: "measure-tip" });
    }
    S.drawLayer.addLayer(layer);
    return layer;
  }

  function drawKey() { return "atlas:draw:" + S.region.id + ":" + S.sheet.id; }
  function saveDrawings() {
    if (!S.drawLayer) return;
    store.set(drawKey(), S.drawLayer.getLayers().map(function (l) { return l.drawData; }));
  }
  function restoreDrawings() {
    (store.get(drawKey()) || []).forEach(function (d) { try { addDrawItem(d); } catch (e) { /* defekten Eintrag überspringen */ } });
  }
  function llArr(ll) { return [Math.round(ll.lat * 1e6) / 1e6, Math.round(ll.lng * 1e6) / 1e6]; }

  function onMapClick(e) {
    if (S.quiz && S.quiz.waiting) { quizAnswer(e.latlng); return; }
    if (EDIT && !S.drawMode) { showCoords(e.latlng); return; }
    switch (S.drawMode) {
      case "point": addDrawItem({ t: "point", ll: [llArr(e.latlng)], c: S.color }); saveDrawings(); break;
      case "text": askText(e, function (txt) { if (txt) { addDrawItem({ t: "text", ll: [llArr(e.latlng)], c: S.color, text: txt }); saveDrawings(); } }); break;
      case "line":
      case "area":
        if (!S.temp) {
          S.temp = { t: S.drawMode, pts: [], layer: (S.drawMode === "area" ? L.polygon([], styleFor(S.color)) : L.polyline([], styleFor(S.color))).addTo(S.map), guide: L.polyline([], { color: S.color, weight: 2, dashArray: "5 6", interactive: false }).addTo(S.map) };
          S.map.on("mousemove", onDrawMove);
          $(".db-finish").hidden = false;
        }
        S.temp.pts.push(e.latlng);
        S.temp.layer.setLatLngs(S.temp.pts);
        updateMeasureHint();
        break;
    }
  }

  function onDrawMove(e) {
    if (!S.temp || !S.temp.pts.length) return;
    var last = S.temp.pts[S.temp.pts.length - 1];
    S.temp.guide.setLatLngs(S.temp.t === "area" && S.temp.pts.length > 1 ? [last, e.latlng, S.temp.pts[0]] : [last, e.latlng]);
    updateMeasureHint(e.latlng);
  }

  function updateMeasureHint(cursor) {
    if (!canMeasure() || !S.temp) return;
    var pts = S.temp.pts.slice();
    if (cursor) pts.push(cursor);
    if (S.temp.t === "line") $("#info").textContent = "Strecke: " + fmtLen(lineLength(pts));
    else $("#info").textContent = "Fläche: " + fmtArea(polygonArea(pts)) + " · Umfang: " + fmtLen(lineLength(pts.concat([pts[0]])));
  }

  function finishShape(silent) {
    var t = S.temp;
    if (!t) return;
    S.map.off("mousemove", onDrawMove);
    S.map.removeLayer(t.layer); S.map.removeLayer(t.guide);
    S.temp = null;
    $(".db-finish").hidden = true;
    $("#info").textContent = "";
    var pts = t.pts;
    // Doppelklick erzeugt zwei Klicks auf denselben Punkt -> Duplikate entfernen
    pts = pts.filter(function (p, i) { return i === 0 || !p.equals(pts[i - 1]); });
    if ((t.t === "line" && pts.length >= 2) || (t.t === "area" && pts.length >= 3)) {
      addDrawItem({ t: t.t, ll: pts.map(llArr), c: S.color });
      saveDrawings();
    } else if (!silent) hint("Zu wenige Punkte.", 1500);
  }

  // Freihand über Pointer-Events (Maus, Stift, Finger)
  function setupFreehand() {
    var mapEl = $("#map"), cur = null;
    mapEl.addEventListener("pointerdown", function (e) {
      if (S.drawMode !== "free" || !S.map) return;
      e.preventDefault();
      mapEl.setPointerCapture(e.pointerId);
      cur = { pts: [S.map.mouseEventToLatLng(e)], layer: L.polyline([], styleFor(S.color)).addTo(S.map) };
    });
    mapEl.addEventListener("pointermove", function (e) {
      if (!cur) return;
      cur.pts.push(S.map.mouseEventToLatLng(e));
      cur.layer.setLatLngs(cur.pts);
    });
    function end() {
      if (!cur) return;
      S.map.removeLayer(cur.layer);
      if (cur.pts.length > 2) { addDrawItem({ t: "free", ll: cur.pts.map(llArr), c: S.color }); saveDrawings(); }
      cur = null;
    }
    mapEl.addEventListener("pointerup", end);
    mapEl.addEventListener("pointercancel", end);
  }

  function askText(e, cb) {
    var box = $("#textinput"), f = $("#textinput-field");
    var oe = e.originalEvent || {};
    box.style.left = Math.min((oe.clientX || 100), window.innerWidth - 240) + "px";
    box.style.top = ((oe.clientY || 100) - 18) + "px";
    box.hidden = false; f.value = ""; f.focus();
    var finished = false;
    function done(val) { if (finished) return; finished = true; box.hidden = true; f.onkeydown = null; f.onblur = null; cb(val); }
    f.onkeydown = function (k) { if (k.key === "Enter") done(f.value.trim()); if (k.key === "Escape") done(""); };
    f.onblur = function () { done(f.value.trim()); };
  }

  // ------------------------------------------------------------------ Quiz
  function startQuiz() {
    var pins = pinsForSheet().slice();
    if (!pins.length) { hint("Für dieses Kartenblatt gibt es keine Quiz-Orte.", 2500); return; }
    for (var i = pins.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = pins[i]; pins[i] = pins[j]; pins[j] = t; }
    setDrawMode(null);
    if (S.drawOn) toggleDraw();
    S.map.closePopup();
    Object.keys(S.pinLayers).forEach(function (k) { S.map.removeLayer(S.pinLayers[k]); });
    if (S.drawLayer) S.map.removeLayer(S.drawLayer);
    S.quiz = { list: pins.slice(0, 8), i: 0, score: 0, marks: L.layerGroup().addTo(S.map) };
    // Für das Einpassen neben dem Quizfenster etwas weiter herauszoomen dürfen
    S.map.setMinZoom(isImage() ? S.baseMinZoom - 3 : Math.max(1, S.baseMinZoom - 2));
    S.map.setMaxBounds(L.latLngBounds([]));
    $("#quiz").hidden = false;
    restoreQuizPos();
    quizAsk();
    updateToolbar();
  }

  // ---- Quizfenster: Karte im freien Bereich daneben einpassen, damit kein Ort verdeckt ist
  function quizBounds() {
    if (isImage() || S.sheet.bounds) return sheetBounds();
    return L.latLngBounds(pinsForSheet().map(pinLatLng)).pad(0.15);
  }

  function quizFit(animate, retried) {
    var map = S.map;
    if (!map || !S.quiz) return;
    map.invalidateSize();
    var vr = $("#viewer").getBoundingClientRect(), W = vr.width, H = vr.height, gap = 10;
    var top = $(".toolbar").getBoundingClientRect().bottom - vr.top + gap, bottom = gap;
    var se = $(".search");
    if (!se.hidden) {
      var sr = se.getBoundingClientRect();
      if (sr.top - vr.top < H / 2) top = Math.max(top, sr.bottom - vr.top + gap);
      else bottom = Math.max(bottom, vr.bottom - sr.top + gap);
    }
    var pr = $("#quiz").getBoundingClientRect();
    var P = { l: pr.left - vr.left - gap, r: pr.right - vr.left + gap, t: pr.top - vr.top - gap, b: pr.bottom - vr.top + gap };
    var full = { x0: gap, x1: W - gap, y0: top, y1: H - bottom };
    var cands = [
      { x0: full.x0, x1: full.x1, y0: full.y0, y1: Math.min(P.t, full.y1) },   // über dem Fenster
      { x0: full.x0, x1: full.x1, y0: Math.max(P.b, full.y0), y1: full.y1 },   // unter dem Fenster
      { x0: full.x0, x1: Math.min(P.l, full.x1), y0: full.y0, y1: full.y1 },   // links davon
      { x0: Math.max(P.r, full.x0), x1: full.x1, y0: full.y0, y1: full.y1 }    // rechts davon
    ];
    var b = quizBounds(), z = map.getZoom();
    var a = map.project(b.getSouthWest(), z), c = map.project(b.getNorthEast(), z);
    var bw = Math.abs(c.x - a.x), bh = Math.abs(c.y - a.y), best = null;
    cands.forEach(function (r) {
      var w = r.x1 - r.x0, h = r.y1 - r.y0;
      if (w < 80 || h < 80) return;
      var sc = Math.min(w / bw, h / bh);
      if (!best || sc > best.sc) { best = r; best.sc = sc; }
    });
    var fullSc = Math.min((full.x1 - full.x0) / bw, (full.y1 - full.y0) / bh);
    if (!best || best.sc * Math.max(bw, bh) < 140 || best.sc < fullSc * 0.5) {
      // Neben dem Fenster ist zu wenig Platz (z. B. am Handy in die Mitte geschoben):
      // Fenster an den Rand zurücksetzen und neu einpassen
      if (!retried && S.quizPos) { resetQuizPos(); return quizFit(animate, true); }
      best = full;
    }
    map.fitBounds(b, { paddingTopLeft: [best.x0, best.y0], paddingBottomRight: [W - best.x1, H - best.y1], animate: animate !== false });
  }

  // ---- Quizfenster verschieben (Maus, Finger, Pfeiltasten; Doppelklick = Ausgangsposition)
  function placeQuiz(x, y) {
    var panel = $("#quiz"), v = $("#viewer");
    x = Math.max(4, Math.min(v.clientWidth - panel.offsetWidth - 4, x));
    y = Math.max(4, Math.min(v.clientHeight - panel.offsetHeight - 4, y));
    panel.style.width = panel.offsetWidth + "px";
    panel.style.left = x + "px"; panel.style.top = y + "px";
    panel.style.right = panel.style.bottom = "auto";
  }
  function quizOffset() {
    var r = $("#quiz").getBoundingClientRect(), v = $("#viewer").getBoundingClientRect();
    return { x: r.left - v.left, y: r.top - v.top };
  }
  function saveQuizPos() {
    var o = quizOffset(), v = $("#viewer");
    S.quizPos = { fx: o.x / v.clientWidth, fy: o.y / v.clientHeight };
    store.set("atlas:quizpos", S.quizPos);
  }
  function resetQuizPos() {
    var panel = $("#quiz");
    panel.style.left = panel.style.top = panel.style.right = panel.style.bottom = panel.style.width = "";
    S.quizPos = null;
    store.set("atlas:quizpos", null);
  }
  function placeQuizDefault() {
    var panel = $("#quiz");
    panel.style.left = panel.style.top = panel.style.right = panel.style.bottom = panel.style.width = "";
  }
  function restoreQuizPos() {
    var pos = S.quizPos || store.get("atlas:quizpos"), v = $("#viewer");
    if (pos && typeof pos.fx === "number") { S.quizPos = pos; placeQuiz(pos.fx * v.clientWidth, pos.fy * v.clientHeight); }
  }
  function setupQuizDrag() {
    var handle = $("#quiz .quiz-head"), drag = null;
    handle.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button")) return;
      var o = quizOffset(), v = $("#viewer").getBoundingClientRect();
      drag = { dx: e.clientX - v.left - o.x, dy: e.clientY - v.top - o.y };
      handle.setPointerCapture(e.pointerId);
      $("#quiz").classList.add("dragging");
      e.preventDefault();
    });
    handle.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var v = $("#viewer").getBoundingClientRect();
      placeQuiz(e.clientX - v.left - drag.dx, e.clientY - v.top - drag.dy);
    });
    function end() {
      if (!drag) return;
      drag = null;
      $("#quiz").classList.remove("dragging");
      saveQuizPos();
    }
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("dblclick", function (e) { if (!e.target.closest("button")) { resetQuizPos(); quizFit(); } });
    handle.addEventListener("keydown", function (e) {
      var st = e.shiftKey ? 60 : 20;
      var d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      if (!d) return;
      e.preventDefault();
      var o = quizOffset();
      placeQuiz(o.x + d[0], o.y + d[1]);
      saveQuizPos();
    });
  }

  function quizAsk() {
    var q = S.quiz, p = q.list[q.i];
    q.marks.clearLayers();
    q.waiting = true;
    $("#quiz-question").innerHTML = "";
    $("#quiz-question").appendChild(document.createTextNode("Wo liegt "));
    $("#quiz-question").appendChild(el("strong", { text: p.name }));
    $("#quiz-question").appendChild(document.createTextNode("? Klicke auf die Karte."));
    $("#quiz-feedback").textContent = ""; $("#quiz-feedback").className = "quiz-feedback";
    $("#quiz-score").textContent = "Frage " + (q.i + 1) + "/" + q.list.length + " · " + q.score + " Punkte";
    $("#quiz-next").hidden = true;
    quizFit(q.i > 0); // erste Frage ohne Animation (vermeidet Konflikt mit laufendem Zoom)
  }

  function quizTolerance() {
    if (S.sheet.quizTolerance) return S.sheet.quizTolerance;
    return isImage() ? Math.max(S.sheet.width, S.sheet.height) * 0.04 : 8000;
  }

  function quizAnswer(ll) {
    var q = S.quiz, p = q.list[q.i], target = pinLatLng(p);
    q.waiting = false;
    var dPx = isImage() ? Math.hypot(ll.lat - target.lat, ll.lng - target.lng) : S.map.distance(ll, target);
    var ok = dPx <= quizTolerance();
    if (ok) q.score++;
    var dist = canMeasure() ? fmtLen(isImage() ? dPx * S.sheet.metersPerPixel : dPx) : null;
    L.circleMarker(ll, { radius: 7, color: "#fff", weight: 2, fillColor: ok ? "#2e8540" : "#b3261e", fillOpacity: 1 }).addTo(q.marks);
    L.polyline([ll, target], { color: "#1f2328", weight: 2, dashArray: "5 6" }).addTo(q.marks);
    L.marker(target, { icon: pinIcon(p, "found") }).addTo(q.marks).bindTooltip(p.name, { permanent: true, direction: "right" });
    var fb = $("#quiz-feedback");
    fb.className = "quiz-feedback " + (ok ? "ok" : "no");
    fb.textContent = ok ? "Richtig!" + (dist ? " (nur " + dist + " daneben)" : "") : "Leider daneben" + (dist ? " – " + dist + " entfernt." : ".");
    $("#quiz-score").textContent = "Frage " + (q.i + 1) + "/" + q.list.length + " · " + q.score + " Punkte";
    var nb = $("#quiz-next");
    nb.hidden = false;
    nb.textContent = q.i + 1 < q.list.length ? "Nächster Ort" : "Auswertung";
    nb.focus();
  }

  function quizNext() {
    var q = S.quiz;
    if (q.i + 1 < q.list.length) { q.i++; quizAsk(); return; }
    q.marks.clearLayers();
    $("#quiz-question").textContent = "Geschafft! Du hast " + q.score + " von " + q.list.length + " Orten gefunden.";
    $("#quiz-feedback").textContent = q.score === q.list.length ? "Perfekt – alle richtig!" : "Starte das Quiz noch einmal, um dich zu verbessern.";
    $("#quiz-feedback").className = "quiz-feedback";
    $("#quiz-next").textContent = "Nochmal";
    q.done = true;
  }

  function stopQuiz() {
    if (!S.quiz) return;
    if (S.map) {
      S.map.removeLayer(S.quiz.marks);
      // Ausgangsansicht ohne Animation herstellen, dann Zoom- und Verschiebegrenzen zurücksetzen
      if (isImage()) S.map.fitBounds(sheetBounds(), { animate: false });
      else S.map.setView(S.sheet.center, S.sheet.zoom, { animate: false });
      if (S.map.getZoom() < S.baseMinZoom) S.map.setZoom(S.baseMinZoom, { animate: false });
      S.map.options.minZoom = S.baseMinZoom;
      S.map.fire("zoomlevelschange");
      if (S.baseMaxBounds) S.map.setMaxBounds(S.baseMaxBounds);
      if (S.drawLayer) S.drawLayer.addTo(S.map);
      Object.keys(S.pinLayers).forEach(function (k) { if (S.activeCats[k]) S.pinLayers[k].addTo(S.map); });
    }
    S.quiz = null;
    $("#quiz").hidden = true;
    updateToolbar();
  }

  // ------------------------------------------------------------------ Bearbeitungsmodus (?edit=1)
  function showCoords(ll) {
    var snippet = isImage()
      ? "x: " + Math.round(ll.lng) + ", y: " + Math.round(S.sheet.height - ll.lat)
      : "lat: " + ll.lat.toFixed(5) + ", lng: " + ll.lng.toFixed(5);
    var input = el("input", { value: snippet, readonly: "", style: "width:100%;font:inherit;padding:4px" });
    L.popup().setLatLng(ll).setContent(el("div", {}, [el("strong", { text: "Koordinaten für die Konfiguration" }), input])).openOn(S.map);
    setTimeout(function () { input.select(); }, 50);
    if (navigator.clipboard) navigator.clipboard.writeText(snippet).catch(function () {});
  }

  // ------------------------------------------------------------------ Vollbild, Lightbox
  function toggleFullscreen() {
    var app = $("#app");
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl || app.classList.contains("pseudo-fullscreen")) {
      if (fsEl) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      app.classList.remove("pseudo-fullscreen", "is-fullscreen");
    } else {
      var req = app.requestFullscreen || app.webkitRequestFullscreen;
      app.classList.add("is-fullscreen");
      if (req) {
        Promise.resolve(req.call(app)).catch(function () { app.classList.add("pseudo-fullscreen"); });
      } else app.classList.add("pseudo-fullscreen");
    }
    setTimeout(function () { if (S.map) S.map.invalidateSize(); }, 250);
  }
  function onFsChange() {
    var on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (!on && !$("#app").classList.contains("pseudo-fullscreen")) $("#app").classList.remove("is-fullscreen");
    setTimeout(function () { if (S.map) S.map.invalidateSize(); }, 250);
  }

  function openLightbox(src, cap) {
    $("#lightbox-img").src = src;
    $("#lightbox-cap").textContent = cap || "";
    $("#lightbox").hidden = false;
  }

  // ------------------------------------------------------------------ Werkzeugleiste
  function toggleDraw() {
    S.drawOn = !S.drawOn;
    $("#drawbar").hidden = !S.drawOn;
    if (!S.drawOn) setDrawMode(null);
    updateToolbar();
  }

  function updateToolbar() {
    var map = isMap();
    var set = function (a, opts) {
      var b = $('.tb[data-action="' + a + '"]');
      if ("disabled" in opts) b.disabled = opts.disabled;
      if ("pressed" in opts) b.setAttribute("aria-pressed", String(opts.pressed));
    };
    set("zoomin", { disabled: !map }); set("zoomout", { disabled: !map });
    set("pins", { disabled: !map || !pinsForSheet().length || !!S.quiz });
    set("grid", { disabled: !map || !S.sheet.grid, pressed: !!(S.map && S.gridLayer && S.map.hasLayer(S.gridLayer)) });
    set("draw", { disabled: !map || !!S.quiz, pressed: S.drawOn && map });
    set("quiz", { disabled: !map || !pinsForSheet().length, pressed: !!S.quiz });
    if (!map) { $("#drawbar").hidden = true; }
    else $("#drawbar").hidden = !S.drawOn;
    $(".search").hidden = !map;
  }

  function onAction(a) {
    switch (a) {
      case "home": if (S.quiz) quizFit(); else if (S.home) S.home(); break;
      case "zoomin": S.map.zoomIn(); break;
      case "zoomout": S.map.zoomOut(); break;
      case "pins": $("#pin-menu").hidden = !$("#pin-menu").hidden; break;
      case "grid": toggleGrid(); break;
      case "draw": toggleDraw(); break;
      case "quiz": if (S.quiz) stopQuiz(); else startQuiz(); break;
      case "quiz-close": stopQuiz(); break;
      case "legend": if ($("#legend").classList.contains("open")) closeLegend(); else openLegend(); break;
      case "legend-close": closeLegend(); break;
      case "fullscreen": toggleFullscreen(); break;
      case "print": window.print(); break;
      case "lightbox-close": $("#lightbox").hidden = true; break;
    }
  }

  // ------------------------------------------------------------------ Start
  function init() {
    document.title = CFG.title;
    $("#app-title").textContent = CFG.title;
    $("#app-subtitle").textContent = CFG.subtitle || "";
    if (params.get("embed") === "1" || params.get("nonav") === "1") $("#app").classList.add("embed");
    if (params.get("region") && !location.hash) location.hash = hashFor(params.get("region"), params.get("sheet"));

    buildRegions();
    buildDrawbar();
    setupFreehand();
    setupQuizDrag();

    document.addEventListener("click", function (e) {
      var b = e.target.closest("[data-action]");
      if (b) { onAction(b.dataset.action); return; }
      if (!e.target.closest(".tb-group")) $("#pin-menu").hidden = true;
      if (!e.target.closest(".search")) $("#search-results").hidden = true;
      if (e.target.id === "lightbox") $("#lightbox").hidden = true;
    });
    $("#quiz-next").addEventListener("click", function () {
      if (S.quiz && S.quiz.done) { stopQuiz(); startQuiz(); } else quizNext();
    });
    $("#search").addEventListener("input", runSearch);
    $("#search").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && runSearch.results && runSearch.results.length) goTo(runSearch.results[0]);
      if (e.key === "Escape") { $("#search-results").hidden = true; }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (!$("#lightbox").hidden) { $("#lightbox").hidden = true; return; }
      if (S.temp) { finishShape(); return; }
      if (S.map && S.map._popup && S.map.hasLayer(S.map._popup)) { S.map.closePopup(); return; }
      if (S.drawMode) { setDrawMode(null); return; }
      closeLegend();
    });
    document.addEventListener("dblclick", function (e) {
      if (S.temp && e.target.closest("#map")) finishShape();
    });
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    window.addEventListener("hashchange", route);
    window.addEventListener("resize", function () {
      if (S.map) S.map.invalidateSize();
      if (S.quiz) { restoreQuizPos(); if (!S.quizPos) placeQuizDefault(); }
    });
    if (EDIT) hint("Bearbeitungsmodus: Klicke in die Karte, um Koordinaten für neue Pins zu erhalten.", 6000);
    route();
  }

  if (!CFG || !CFG.regions || !CFG.regions.length) {
    document.body.textContent = "Keine Konfiguration gefunden (config/atlas-config.js).";
    return;
  }
  init();
})();
