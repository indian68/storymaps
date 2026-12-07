/*
 * Interaktiver Atlas – Programmlogik
 * Inhalte: config/atlas-config.js (window.ATLAS_CONFIG), Kartendaten: data/*.js (window.ATLAS_DATA).
 * Abhängigkeit: Leaflet 1.9 (vendor/leaflet).
 *
 * Kartenblatt-Typen: image (eigenes Bild, Pixel- oder Geokoordinaten), tiles (Online-Kacheln),
 * vector (Kartendaten mit Ebenen, auch als stumme Karte), picture (Bild mit Lupe).
 *
 * Vorschau-Schnittstelle für den Editor (index.html?preview=1), per postMessage:
 *   an den Atlas:  atlas:config {config, assets:{pfad: Blob}}, atlas:pick, atlas:getView, atlas:goto {region, sheet}
 *   vom Atlas:     atlas:ready, atlas:route {region, sheet}, atlas:picked {coords}, atlas:view {center, zoom, bounds}
 */
(function () {
  "use strict";

  var CFG = window.ATLAS_CONFIG;
  window.ATLAS_DATA = window.ATLAS_DATA || {};
  var DATA = window.ATLAS_DATA;
  var ASSETS = {};
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var params = new URLSearchParams(location.search);
  var EDIT = params.get("edit") === "1";
  var PREVIEW = params.get("preview") === "1";
  var COLORS = ["#c0272d", "#1f6fb2", "#2e8540", "#e07b00", "#1f2328"];
  var DISTRICT_COLORS = ["#f3d9a4", "#cfe5b4", "#f2c4c0", "#cbd8f0", "#e7d2ee", "#f6e7a2", "#bfe3e0", "#f0cfb0"];
  // Trennzeichen im Direktlink (#region/blatt). Gelesen werden immer "/" und "--".
  var SEP = window.ATLAS_HASH_SEP || "/";
  function hashFor(region, sheet) { return region + (sheet ? SEP + sheet : ""); }

  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ohne Speicher weiter */ } }
  };

  var S = {
    region: null, sheet: null, map: null, inited: false,
    pinLayers: {}, pinMarkers: [], activeCats: {},
    gridLayer: null, gridOn: true, gridCells: [],
    drawLayer: null, drawMode: null, drawOn: false, color: COLORS[0], temp: null,
    vec: null, quiz: null, ex: null, pick: false, panelPos: {}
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
  function asset(p) { return (p && ASSETS[p]) || p || ""; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function letters(i) { return String.fromCharCode(65 + i); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  // Passpunkte eines Bildes (Blatt oder Hintergrundbild) -> affine Lage, null wenn weniger als 3
  var georefCache = {};
  function georefOf(o) {
    if (!o || !o.georef || !window.AtlasGeoref) return null;
    var key = JSON.stringify(o.georef.points || []);
    if (!(key in georefCache)) georefCache[key] = window.AtlasGeoref.fit(o.georef.points);
    return georefCache[key];
  }
  function isPixel() { return !!S.sheet && S.sheet.type === "image" && !S.sheet.bounds && !georefOf(S.sheet); }
  // Eigenes Bild als Ebene: Passpunkte (gedreht/verzerrt) oder Bildränder (achsenparallel)
  function imageLayer(o, opts) {
    var g = georefOf(o);
    if (g && o.width && o.height) return new window.AtlasGeoref.AffineOverlay(asset(o.src), o.width, o.height, g.affine, opts);
    if (o.bounds) return L.imageOverlay(asset(o.src), o.bounds, opts);
    return null;
  }
  function isMap() { return !!S.sheet && ["image", "tiles", "vector"].indexOf(S.sheet.type) >= 0 && !sheetMissing(S.sheet); }
  function dataset() { return S.sheet && S.sheet.type === "vector" ? DATA[S.sheet.data] : null; }

  // Bildkoordinaten (x/y von links oben) <-> Leaflet (CRS.Simple: y nach oben)
  function pinLatLng(p) {
    if (isPixel()) return L.latLng(S.sheet.height - p.y, p.x);
    return L.latLng(p.lat, p.lng);
  }
  function sheetBounds() {
    var sh = S.sheet;
    if (isPixel()) return L.latLngBounds([0, 0], [sh.height, sh.width]);
    if (sh.type === "vector" && dataset()) return L.latLngBounds(dataset().focus || dataset().bounds);
    if (sh.bounds) return L.latLngBounds(sh.bounds);
    return null;
  }

  // Strecken/Flächen in Metern
  function distance(a, b) {
    if (isPixel()) return Math.hypot(a.lat - b.lat, a.lng - b.lng) * (S.sheet.metersPerPixel || 0);
    return S.map.distance(a, b);
  }
  function lineLength(lls) {
    var d = 0;
    for (var i = 1; i < lls.length; i++) d += distance(lls[i - 1], lls[i]);
    return d;
  }
  function projM(ll, k) {   // Meter in lokaler Projektion
    var p = L.CRS.EPSG3857.project(L.latLng(ll));
    return [p.x * k, p.y * k];
  }
  function polygonArea(lls) {
    if (lls.length < 3) return 0;
    var k = Math.cos(lls[0].lat * Math.PI / 180);
    var pts = lls.map(function (ll) {
      if (isPixel()) { var m = S.sheet.metersPerPixel || 0; return [ll.lng * m, ll.lat * m]; }
      return projM(ll, k);
    });
    var a = 0;
    for (var i = 0; i < pts.length; i++) {
      var j = (i + 1) % pts.length;
      a += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
    }
    return Math.abs(a / 2);
  }
  function canMeasure() { return !isPixel() || !!S.sheet.metersPerPixel; }
  function fmtLen(m) { return m >= 1000 ? (m / 1000).toLocaleString("de-AT", { maximumFractionDigits: 1 }) + " km" : Math.round(m) + " m"; }
  function fmtArea(m2) { return m2 >= 1e6 ? (m2 / 1e6).toLocaleString("de-AT", { maximumFractionDigits: 1 }) + " km²" : Math.round(m2).toLocaleString("de-AT") + " m²"; }

  function hint(text, ms) {
    var h = $("#hint");
    if (!text) { h.hidden = true; return; }
    h.textContent = text; h.hidden = false;
    clearTimeout(hint._t);
    if (ms) hint._t = setTimeout(function () { h.hidden = true; }, ms);
  }
  function post(msg) { if (PREVIEW && window.parent !== window) window.parent.postMessage(msg, "*"); }

  // ------------------------------------------------------------------ Navigation
  function buildRegions() {
    var ul = $("#region-list");
    ul.innerHTML = "";
    CFG.regions.forEach(function (r) {
      ul.appendChild(el("li", {}, [el("a", { href: "#" + r.id, "data-region": r.id }, [r.name, r.description ? el("small", { text: r.description }) : null])]));
    });
  }

  function sheetThumb(sh) {
    if (sh.thumb) return asset(sh.thumb);
    if (sh.src) return asset(sh.src);
    if (sh.backgroundImage && sh.backgroundImage.src) return asset(sh.backgroundImage.src);
    var ds = sh.type === "vector" && DATA[sh.data];
    if (ds && ds.background) return asset(ds.background.src);
    var shipped = (window.ATLAS_DATASETS || []).some(function (d) { return d.key === sh.data; });
    if (sh.type === "vector" && !ds && shipped) return asset("assets/maps/" + sh.data + "-relief.jpg");
    if (sh.type === "tiles") return "assets/maps/thumb-online-karte.svg";
    return "";
  }

  function buildSheets() {
    var list = $("#sheet-list");
    list.innerHTML = "";
    S.region.sheets.forEach(function (sh) {
      list.appendChild(el("button", {
        class: "sheet", role: "tab", "data-sheet": sh.id, "aria-selected": "false",
        onclick: function () { location.hash = hashFor(S.region.id, sh.id); }
      }, [sheetThumb(sh) ? el("img", { src: sheetThumb(sh), alt: "", loading: "lazy", onerror: function () { this.replaceWith(el("i", { class: "thumb-empty" })); } }) : el("i", { class: "thumb-empty" }), el("span", { text: sh.label })]));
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
    post({ type: "atlas:route", region: region.id, sheet: sheet.id });
  }

  // ------------------------------------------------------------------ Kartendaten bei Bedarf laden
  // data/<key>.js wird erst geladen, wenn ein Kartenblatt sie braucht (funktioniert auch per Doppelklick).
  var dataLoading = {};
  function ensureData(key, cb) {
    if (!key || DATA[key]) { cb(); return; }
    if (dataLoading[key]) { dataLoading[key].push(cb); return; }
    dataLoading[key] = [cb];
    var sc = document.createElement("script");
    sc.src = asset("data/" + key + ".js");
    sc.onload = sc.onerror = function () {
      DATA = window.ATLAS_DATA || {};
      var cbs = dataLoading[key]; delete dataLoading[key];
      cbs.forEach(function (f) { f(); });
    };
    document.head.appendChild(sc);
  }

  // ------------------------------------------------------------------ Kartenblatt laden
  function loadSheet(sheet) {
    if (sheet.type === "vector" && !DATA[sheet.data]) {
      ensureData(sheet.data, function () { if (S.pendingSheet === sheet) { S.pendingSheet = null; loadSheet(sheet); } });
      S.pendingSheet = sheet;
      return;
    }
    stopQuiz(true);
    stopExercise(true);
    setDrawMode(null);
    closeLegend();
    if (S.map) { S.map.remove(); S.map = null; }
    S.sheet = sheet;
    S.pinLayers = {}; S.pinMarkers = []; S.gridLayer = null; S.drawLayer = null; S.vec = null; S.gridCells = [];
    $$(".sheet").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.sheet === sheet.id)); });
    $("#info").textContent = "";
    $("#search").value = ""; $("#search-results").hidden = true;
    $("#layer-menu").hidden = true; $("#pin-menu").hidden = true;

    var mapEl = $("#map"), pic = $("#picture"), empty = $("#sheet-empty");
    // Reste eines fehlgeschlagenen Aufbaus entfernen, damit Leaflet neu starten kann
    if (mapEl._leaflet_id) { delete mapEl._leaflet_id; mapEl.innerHTML = ""; mapEl.className = "map"; }
    var missing = sheetMissing(sheet);
    empty.hidden = !missing;
    if (missing) {
      mapEl.hidden = true; pic.hidden = true;
      $("#sheet-empty-text").textContent = missing;
    } else if (sheet.type === "picture") {
      mapEl.hidden = true; pic.hidden = false;
      setupPicture(sheet);
    } else {
      pic.hidden = true; mapEl.hidden = false;
      try { setupMap(sheet); } catch (err) {
        if (S.map) { try { S.map.remove(); } catch (e2) { /* egal */ } S.map = null; }
        mapEl.hidden = true; empty.hidden = false;
        $("#sheet-empty-text").textContent = "Dieses Kartenblatt konnte nicht angezeigt werden: " + err.message;
      }
    }
    updateToolbar();
    buildLegend();
  }

  // Abstand oben, damit nichts unter der Werkzeugleiste liegt (sie kann zweizeilig sein)
  function topPad() {
    var tb = $(".toolbar").getBoundingClientRect(), mc = $("#map").getBoundingClientRect();
    return Math.max(8, Math.round(tb.bottom - mc.top + 6));
  }
  function fitOpts(extra) {
    var o = { paddingTopLeft: [8, topPad()], paddingBottomRight: [8, 8] };
    Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }

  // Liefert einen Hinweis, wenn dem Kartenblatt noch etwas Wesentliches fehlt (z. B. frisch im Editor angelegt)
  function sheetMissing(sh) {
    if (sh.type === "image" && !sh.src) return "Für dieses Kartenblatt ist noch kein Kartenbild hinterlegt.";
    if (sh.type === "image" && georefOf(sh) && !(sh.width > 0 && sh.height > 0)) return "Für die Passpunkte fehlen Breite und Höhe des Kartenbildes.";
    if (sh.type === "image" && !sh.bounds && !(sh.width > 0 && sh.height > 0)) return "Für dieses Kartenbild fehlen Breite und Höhe.";
    if (sh.type === "picture" && !sh.src) return "Für dieses Blatt ist noch kein Bild hinterlegt.";
    if (sh.type === "tiles" && (!sh.url || !sh.center)) return "Für diese Online-Karte fehlen Kachel-Adresse oder Startpunkt.";
    if (sh.type === "vector" && !DATA[sh.data]) return "Die Kartendaten „" + sh.data + "“ sind nicht eingebunden.";
    return "";
  }

  // Kacheln eines großen Kartenbildes: <path>/<stufe>/<x>/<y>.jpg, Stufe <levels> = Originalgröße,
  // jede Stufe darunter halb so groß; Randkacheln sind PNG (durchsichtig außerhalb des Bildes)
  function tileLayerFor(sheet, bounds) {
    var t = sheet.tiles, TS = t.size || 512, K = t.levels;
    var Layer = L.TileLayer.extend({
      getTileUrl: function (c) {
        var k = c.z + K, sc = Math.pow(2, k - K);
        var w = Math.ceil(sheet.width * sc), h = Math.ceil(sheet.height * sc);
        if (c.x < 0 || c.y < 0 || c.x * TS >= w || c.y * TS >= h) return L.Util.emptyImageUrl;
        var edge = (c.x + 1) * TS > w || (c.y + 1) * TS > h;
        return asset(t.path + "/" + k + "/" + c.x + "/" + c.y + "." + (edge ? "png" : t.ext || "jpg"));
      }
    });
    return new Layer("", { tileSize: TS, minNativeZoom: -K, maxNativeZoom: 0, minZoom: -30, maxZoom: 30, noWrap: true,
      bounds: bounds, keepBuffer: 1, attribution: sheet.attribution || "" });
  }

  function setupMap(sheet) {
    var map, fitB = null;
    if (isPixel()) {
      var tiled = sheet.tiles && sheet.tiles.path && sheet.tiles.levels >= 0;
      // Gekachelte Karten: y wird von oben gezählt, damit die Kacheln genau am Bildrand beginnen
      var crs = tiled ? L.extend({}, L.CRS.Simple, { transformation: new L.Transformation(1, 0, -1, sheet.height) }) : L.CRS.Simple;
      map = L.map("map", { crs: crs, zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, minZoom: -12, maxBoundsViscosity: 0.9 });
      fitB = L.latLngBounds([0, 0], [sheet.height, sheet.width]);
      L.imageOverlay(asset(sheet.src), fitB, { attribution: tiled ? "" : sheet.attribution || "" }).addTo(map);
      if (tiled) tileLayerFor(sheet, fitB).addTo(map);
      map.fitBounds(fitB, fitOpts());
      map.setMinZoom(map.getZoom());
      map.setMaxZoom(Math.max(map.getZoom() + (sheet.extraZoomLevels || 3), tiled ? 1 : -99));
      map.setMaxBounds(fitB.pad(0.35));
    } else if (sheet.type === "tiles") {
      map = L.map("map", { zoomControl: false, minZoom: sheet.minZoom || 3, maxZoom: sheet.maxZoom || 18, maxBoundsViscosity: 0.8 });
      var errors = 0, loaded = 0, gaveUp = false;
      var layer = L.tileLayer(sheet.url, { attribution: sheet.attribution, maxZoom: sheet.maxZoom || 18, subdomains: sheet.subdomains || "abc" }).addTo(map);
      layer.on("tileload", function () { loaded++; });
      layer.on("tileerror", function () {
        // Einzelne fehlende Kacheln sind normal (z. B. liefert basemap.at außerhalb Österreichs nichts).
        // Nur wenn der Dienst gar nichts liefert, gilt er als ausgefallen.
        if (gaveUp || loaded > 0 || ++errors < 6) return;
        gaveUp = true;
        // OpenStreetMap verlangt die Herkunftsangabe einer Webseite – bei lokal geöffneten Dateien fehlt sie.
        if (sheet.fallbackUrl && /^https?:$/.test(location.protocol)) {
          map.removeLayer(layer);
          L.tileLayer(sheet.fallbackUrl, { attribution: sheet.fallbackAttribution, maxZoom: 19 }).addTo(map);
          hint("Der Kartendienst antwortet nicht – Ersatzkarte (OpenStreetMap) geladen.", 4000);
        } else {
          hint("Die Online-Karte ist gerade nicht erreichbar. Die übrigen Kartenblätter funktionieren auch ohne Internet.", 6000);
        }
      });
      if (sheet.bounds) map.setMaxBounds(L.latLngBounds(sheet.bounds).pad(0.3));
      map.setView(sheet.center, sheet.zoom);
    } else {
      // Geokoordinaten: eigenes Bild mit Bounds oder Vektorkarte
      map = L.map("map", { zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, maxBoundsViscosity: 0.8 });
      var outer;
      if (sheet.type === "image") {
        var ov = imageLayer(sheet, { attribution: sheet.attribution || "" }).addTo(map);
        outer = fitB = ov.getBounds();
      } else {
        var ds = DATA[sheet.data];
        if (!ds) { hint("Kartendaten „" + sheet.data + "“ nicht gefunden (data/" + sheet.data + ".js eingebunden?).", 6000); ds = { layers: {}, bounds: [[46, 9], [49, 17]] }; }
        fitB = L.latLngBounds(ds.focus || ds.bounds);
        outer = L.latLngBounds(ds.bounds || ds.focus);
        map.attributionControl.addAttribution(ds.attribution || "");
      }
      map.fitBounds(fitB, fitOpts());
      map.setMinZoom(map.getZoom() - 0.5);
      map.setMaxZoom(map.getZoom() + (sheet.extraZoomLevels || 4));
      map.setMaxBounds(outer.pad(0.4));
    }
    map.attributionControl.setPrefix(false);
    S.map = map;
    S.baseMinZoom = map.getMinZoom();
    S.baseZoom = map.getZoom();
    S.baseMaxBounds = map.options.maxBounds || null;
    S.home = function (animate) {
      if (fitB) map.fitBounds(fitB, fitOpts({ animate: animate !== false }));
      else map.setView(sheet.center, sheet.zoom, { animate: animate !== false });
    };

    if (sheet.type === "vector") buildVector(sheet);
    if (sheet.grid && sheetBounds()) buildGrid(sheet.grid);
    buildPins();
    S.drawLayer = L.featureGroup().addTo(map);
    restoreDrawings();
    map.on("click", onMapClick);
    map.on("zoomend", updateZoomClasses);
    updateZoomClasses();
    map.on("popupopen", function (e) {
      // Popup an Kartenhöhe und Werkzeugleiste anpassen (scrollt bei langen Texten)
      var tb = $(".toolbar").getBoundingClientRect(), mc = map.getContainer().getBoundingClientRect();
      var top = Math.max(70, Math.round(tb.bottom - mc.top + 10));
      var mh = Math.max(160, map.getSize().y - top - 60), o = e.popup.options;
      // Verschiebegrenze aufheben, solange das Popup offen ist – sonst kann die Karte nicht ausweichen
      if (map.options.maxBounds && !S.quiz && !S.ex) { S.popupBounds = map.options.maxBounds; map.setMaxBounds(L.latLngBounds([])); }
      o.maxHeight = mh; o.autoPanPaddingTopLeft = [20, top];
      e.popup.update();
    });
    map.on("popupclose", function () {
      if (S.popupBounds && !S.quiz && !S.ex) { map.setMaxBounds(S.popupBounds); }
      S.popupBounds = null;
    });
  }

  function updateZoomClasses() {
    if (!S.map) return;
    var dz = S.map.getZoom() - S.baseZoom, c = S.map.getContainer();
    c.classList.toggle("z1", dz >= 0.7);
    c.classList.toggle("z2", dz >= 1.5);
  }

  // ------------------------------------------------------------------ Vektorkarten (Ebenen, stumme Karte)
  function geomLines(g) { return g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []; }
  function geomRings(g) { return g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? [].concat.apply([], g.coordinates) : []; }
  function featureLabelLL(f) {
    var p = f.properties || {};
    if (p.lp) return L.latLng(p.lp);
    if (f.geometry.type === "Point") return L.latLng(f.geometry.coordinates[1], f.geometry.coordinates[0]);
    return L.geoJSON(f).getBounds().getCenter();
  }
  function labelIcon(cls, html) { return L.divIcon({ className: "vlabel " + cls, html: html, iconSize: [0, 0] }); }

  function placeIcon(rank) {
    var cls = rank >= 4 ? "sym-metro" : rank === 3 ? "sym-capital" : rank === 2 ? "sym-town" : "sym-dot";
    return L.divIcon({ className: "vsym " + cls, html: "<i></i>", iconSize: [0, 0] });
  }

  function buildVector(sheet) {
    var ds = DATA[sheet.data] || { layers: {} }, map = S.map;
    var blank = !!sheet.blank;
    S.vec = { ds: ds, layers: {}, order: [], bg: null, bgOn: false, labelsOn: !blank, suppress: 0, features: [] };
    var own = sheet.backgroundImage && sheet.backgroundImage.src && imageLayer(sheet.backgroundImage, { interactive: false, className: "relief own-bg", opacity: sheet.backgroundImage.opacity || 1 });
    if (own) {
      S.vec.bg = own; S.vec.bgOwn = true; S.vec.bgLabel = sheet.backgroundImage.label || "Eigenes Kartenbild";
      S.vec.bgOn = true;
    } else if (ds.background && sheet.background !== false) {
      S.vec.bg = imageLayer(ds.background, { interactive: false, className: "relief" });
      S.vec.bgLabel = ds.background.label || "Relief";
      S.vec.bgOn = true;
    }
    var withBg = !!S.vec.bg;
    var hidden = sheet.hiddenLayers || [];
    (sheet.layers || Object.keys(ds.layers)).forEach(function (id) {
      var def = ds.layers[id];
      if (!def) return;
      var geo = L.layerGroup(), lab = L.layerGroup();
      var kind = def.kind;
      var feats = (def.data && def.data.features) || [];
      feats.forEach(function (f) {
        var p = f.properties || {}, name = p.name || "";
        var ll = featureLabelLL(f);
        switch (kind) {
          case "context":
            geo.addLayer(L.geoJSON(f, { interactive: false, style: { color: "#9a958b", weight: 1, fill: !withBg, fillColor: "#e4e1da", fillOpacity: 0.6 } }));
            break;
          case "border":
            geo.addLayer(L.geoJSON(f, { interactive: false, style: { color: "#7d1f24", weight: sheet.districtFill ? 3.5 : 3, opacity: 0.9, fill: false, dashArray: sheet.districtFill ? null : "10 4 2 4" } }));
            break;
          case "districts":
            var fill = sheet.districtFill;
            var lay = L.geoJSON(f, { style: {
              color: "#5f646b", weight: fill ? 1.4 : 1.2, opacity: 0.85, dashArray: fill ? null : "5 4",
              fill: true, fillColor: p.city ? "#ffffff" : DISTRICT_COLORS[(p.c || 0) % DISTRICT_COLORS.length],
              fillOpacity: fill ? (p.city ? 0.8 : 0.7) : 0
            } });
            if (!blank) {
              lay.on("mouseover", function (e) { e.layer.setStyle({ weight: 3 }); $("#info").textContent = "Bezirk " + name; });
              lay.on("mouseout", function (e) { e.layer.setStyle({ weight: fill ? 1.4 : 1.2 }); $("#info").textContent = ""; });
            }
            geo.addLayer(lay);
            if (!p.city) lab.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: labelIcon("vl-district", "<span>" + esc(name) + "</span>") }));
            break;
          case "lakes":
            geo.addLayer(L.geoJSON(f, { interactive: false, style: { color: "#3f7fb3", weight: 1, fillColor: "#9cc9ea", fillOpacity: 1 } }));
            lab.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: labelIcon("vl-water", "<span>" + esc(name) + "</span>") }));
            break;
          case "rivers":
            geo.addLayer(L.geoJSON(f, { interactive: false, style: { color: "#2f74b5", weight: p.rank >= 3 ? 3.6 : 2.2, opacity: 0.95, lineCap: "round" } }));
            (p.lps && p.lps.length ? p.lps : [p.lp || [ll.lat, ll.lng]]).forEach(function (lp) {
              lab.addLayer(L.marker(lp, { interactive: false, keyboard: false, icon: labelIcon("vl-water" + (p.rank >= 3 ? " vl-big" : ""), "<span>" + esc(name) + "</span>") }));
            });
            break;
          case "peaks":
            geo.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: "vsym sym-peak", html: "<i></i>", iconSize: [0, 0] }) }));
            lab.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: labelIcon("vl-peak", "<span>" + esc(name) + (p.ele ? "<small>" + p.ele + " m</small>" : "") + "</span>") }));
            break;
          case "places":
            geo.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: placeIcon(p.rank || 1) }));
            lab.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: labelIcon("vl-place r" + (p.rank || 1) + ((p.rank || 1) < 2 ? " vl-minor" : ""), "<span>" + esc(name) + "</span>") }));
            break;
          case "regions":
            lab.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: labelIcon("vl-region", "<span>" + esc(name) + "</span>") }));
            break;
          case "labels":
            lab.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: labelIcon("vl-context", "<span>" + esc(name) + "</span>") }));
            break;
        }
        if (["context", "border", "labels"].indexOf(kind) < 0) S.vec.features.push({ name: name, kind: kind, layer: id, f: f, ll: ll });
      });
      S.vec.layers[id] = { id: id, def: def, geo: geo, lab: lab, on: hidden.indexOf(id) < 0 };
      S.vec.order.push(id);
    });
    applyVector();
    buildLayerMenu();
  }

  function applyVector() {
    var v = S.vec, map = S.map;
    if (!v) return;
    if (v.bg) { if (v.bgOn) v.bg.addTo(map); else map.removeLayer(v.bg); }
    v.order.forEach(function (id) {
      var l = v.layers[id];
      if (l.on) l.geo.addTo(map); else map.removeLayer(l.geo);
      if (l.on && v.labelsOn && !v.suppress) l.lab.addTo(map); else map.removeLayer(l.lab);
    });
    if (v.bg && v.bgOn) v.bg.bringToBack();
  }

  function buildLayerMenu() {
    var menu = $("#layer-menu"), v = S.vec;
    menu.innerHTML = "";
    if (!v) return;
    function row(label, checked, onchange, cls) {
      var cb = el("input", { type: "checkbox" });
      cb.checked = checked;
      cb.addEventListener("change", function () { onchange(cb.checked); });
      menu.appendChild(el("label", { class: cls || "" }, [cb, label]));
    }
    if (v.bg) row(v.bgLabel, v.bgOn, function (on) { v.bgOn = on; applyVector(); });
    v.order.slice().reverse().forEach(function (id) {
      var l = v.layers[id];
      row(l.def.label || id, l.on, function (on) { l.on = on; applyVector(); });
    });
    row(S.sheet.blank ? "Beschriftungen (Lösung)" : "Beschriftungen", v.labelsOn, function (on) { v.labelsOn = on; applyVector(); }, "sep");
  }

  // ------------------------------------------------------------------ Bild mit Lupe
  function setupPicture(sheet) {
    var img = $("#picture-img"), lens = $("#lens"), box = $("#picture");
    var src = asset(sheet.src);
    img.src = src; img.alt = sheet.label;
    var factor = sheet.magnifier || 2.5;
    lens.style.backgroundImage = "url('" + src + "')";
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
    hint("Fahre mit der Maus oder dem Finger über das Bild – die Lupe vergrößert.", 3500);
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
    var gl = function (ll, txt) { layer.addLayer(L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: "grid-label", html: txt, iconSize: [20, 16] }) })); };
    for (c = 0; c < g.cols; c++) {
      gl([north - dLat * 0.08, west + (c + 0.5) * dLng], letters(c));
      gl([south + dLat * 0.08, west + (c + 0.5) * dLng], letters(c));
    }
    for (r = 0; r < g.rows; r++) gl([north - (r + 0.5) * dLat, west + dLng * 0.06], String(r + 1));
    S.gridLayer = layer;
    if (S.gridOn) layer.addTo(S.map);
  }
  function gridCellOf(ll) {
    for (var i = 0; i < S.gridCells.length; i++) if (S.gridCells[i].bounds.contains(ll)) return S.gridCells[i].name;
    return null;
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
      html: '<div class="pin-body" style="background:' + cat.color + '"></div><div class="pin-sym">' + esc(sym) + "</div>",
      iconSize: [30, 30], iconAnchor: [15, 36], popupAnchor: [0, -34], tooltipAnchor: [14, -18]
    });
  }

  // includeHidden: auch Pins, die auf diesem Blatt nicht angezeigt werden (pins: false),
  // z. B. als unsichtbare Ziele für Quiz und Beschriftungsübung auf einer stummen Karte
  function pinsForSheet(includeHidden) {
    if (!S.sheet || !isMap()) return [];
    var pix = isPixel();
    return (S.region.pins || []).filter(function (p) {
      if (p.sheets && p.sheets.length && p.sheets.indexOf(S.sheet.id) < 0) return false;
      if (S.sheet.pins === false && !includeHidden) return false;
      return pix ? (typeof p.x === "number" && typeof p.y === "number") : (typeof p.lat === "number" && typeof p.lng === "number");
    });
  }

  function buildPins() {
    Object.keys(CFG.categories).forEach(function (k) {
      S.pinLayers[k] = L.layerGroup();
      if (S.activeCats[k] === undefined) S.activeCats[k] = CFG.pinsVisibleByDefault !== false;
    });
    pinsForSheet().forEach(function (p) {
      var m = L.marker(pinLatLng(p), { icon: pinIcon(p), title: p.name, riseOnHover: true });
      m.bindTooltip(p.name, { direction: "right" });
      var node = null; // Inhalt nur einmal erzeugen: update() würde ihn sonst neu bauen
      m.bindPopup(function () { return node || (node = popupContent(p, m)); }, { maxWidth: 320, minWidth: 260, autoPanPaddingTopLeft: [20, 70], autoPanPaddingBottomRight: [20, 20] });
      m.pin = p;
      (S.pinLayers[p.category] || (S.pinLayers[p.category] = L.layerGroup())).addLayer(m);
      S.pinMarkers.push(m);
    });
    showPins(true);
    buildPinMenu();
  }
  function showPins(on) {
    Object.keys(S.pinLayers).forEach(function (k) {
      if (on && S.activeCats[k]) S.pinLayers[k].addTo(S.map); else S.map.removeLayer(S.pinLayers[k]);
    });
  }

  function popupContent(p, marker) {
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
      var src = asset(p.image);
      box.appendChild(el("img", { class: "pop-img", src: src, alt: p.title || p.name,
        onclick: function () { openLightbox(src, (p.title || p.name) + (p.credit ? " – " + p.credit : "")); },
        // nach dem Laden neu ausrichten, damit das Popup nicht unter die Werkzeugleiste wächst
        onload: function () { if (marker && marker.isPopupOpen()) marker.getPopup().update(); } }));
      if (p.credit) box.appendChild(el("div", { class: "pop-credit", text: p.credit }));
    }
    if (p.task && p.task.question) {
      var ans = el("div", { class: "pop-answer", text: p.task.answer || "", hidden: "" });
      var btn = el("button", { class: "btn btn-ghost", text: "Lösung anzeigen", onclick: function () { ans.hidden = !ans.hidden; btn.textContent = ans.hidden ? "Lösung anzeigen" : "Lösung verbergen"; } });
      box.appendChild(el("div", { class: "pop-task" }, [el("p", {}, [el("strong", { text: "Aufgabe: " }), p.task.question]), p.task.answer ? btn : null, ans]));
    }
    if (p.link && p.link.sheet) {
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
      case "metro": s += '<circle cx="17" cy="11" r="8" fill="#fff" stroke="#222" stroke-width="2"/><circle cx="17" cy="11" r="4" fill="#222"/>'; break;
      case "town": s += '<circle cx="17" cy="11" r="6" fill="#222" stroke="#fff" stroke-width="2"/><circle cx="17" cy="11" r="2" fill="#fff"/>'; break;
      case "dot": s += '<circle cx="17" cy="11" r="4" fill="#222" stroke="#fff" stroke-width="1.5"/>'; break;
      case "peak": s += '<path d="M17 4l7 13H10z" fill="#5a3b22"/>'; break;
      case "pin": s += '<g transform="translate(17 13) rotate(-45)"><path d="M-7 -7h7a7 7 0 010 14 7 7 0 01-7-7z" fill="' + it.color + '" stroke="#fff" stroke-width="1.5"/></g>'; break;
      default: return null;
    }
    return s + "</svg>";
  }

  function autoLegend() {
    var v = S.vec, out = [];
    if (!v) return out;
    if (v.bg && !v.bgOwn) out.push({ type: "gradient", label: "Höhe über dem Meer" });
    v.order.forEach(function (id) {
      var k = v.layers[id].def.kind;
      if (k === "border") out.push({ type: "border", label: "Landesgrenze" });
      if (k === "districts") out.push(S.sheet.districtFill ? { type: "area", color: DISTRICT_COLORS[1], label: "Bezirk (Statutarstadt: weiß)" } : { type: "line", color: "#5f646b", width: 2, dash: "5 4", label: "Bezirksgrenze" });
      if (k === "rivers") out.push({ type: "line", color: "#2f74b5", width: 3, label: "Fluss" });
      if (k === "lakes") out.push({ type: "area", color: "#9cc9ea", label: "See" });
      if (k === "peaks") out.push({ type: "peak", label: "Berg mit Höhe" });
      if (k === "places") out.push({ type: "capital", label: "Landeshauptstadt" }, { type: "town", label: "Bezirkshauptort / Statutarstadt" }, { type: "dot", label: "weitere Stadt" }, { type: "metro", label: "Bundeshauptstadt" });
    });
    return out;
  }

  function buildLegend() {
    var body = $("#legend-body");
    body.innerHTML = "";
    var items = (S.sheet.legend && S.sheet.legend.length ? S.sheet.legend : autoLegend()).slice();
    body.appendChild(el("h4", { text: S.sheet.label }));
    var ul = el("ul");
    items.forEach(function (it) {
      if (it.type === "note") { body.appendChild(el("p", { class: "note", text: it.label })); return; }
      if (it.type === "gradient") {
        var hy = (S.vec && S.vec.ds.hypso) || [[140, "#a9cf8f"], [600, "#efdca0"], [1300, "#c99a6c"], [2100, "#f4f2ef"]];
        var lo = hy[0][0], hi = hy[hy.length - 1][0];
        var grad = "linear-gradient(90deg, " + hy.map(function (s) { return s[1] + " " + Math.round((s[0] - lo) / (hi - lo) * 100) + "%"; }).join(", ") + ")";
        var ticks = [lo, lo + (hi - lo) / 3, lo + 2 * (hi - lo) / 3, hi].map(function (v, i) { var r = Math.round(v / 100) * 100; return "<span>" + (i === 0 ? lo : r).toLocaleString("de-AT") + (i === 0 || i === 3 ? " m" : "") + "</span>"; }).join("");
        var bar = el("div", { class: "bar" }); bar.style.background = grad;
        body.appendChild(el("div", { class: "legend-gradient" }, [el("span", { text: it.label }), bar, el("div", { class: "ticks", html: ticks })]));
        return;
      }
      var sym = legendSymbol(it);
      var li = el("li", { html: (sym || "") + "<span></span>" });
      li.querySelector("span").textContent = it.label;
      ul.appendChild(li);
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
    if (S.vec && S.vec.ds.attribution) body.appendChild(el("p", { class: "note small", text: "Quellen: " + S.vec.ds.attribution }));
    if (!items.length && !(isMap() && pinsForSheet().length)) body.appendChild(el("p", { class: "note", text: "Für dieses Kartenblatt ist keine Legende hinterlegt." }));
  }
  function openLegend() { $("#legend").classList.add("open"); $("#legend").setAttribute("aria-hidden", "false"); }
  function closeLegend() { $("#legend").classList.remove("open"); $("#legend").setAttribute("aria-hidden", "true"); }

  // ------------------------------------------------------------------ Suche
  var KIND_LABEL = { places: "Stadt", peaks: "Berg", rivers: "Fluss", lakes: "See", regions: "Landschaft", districts: "Bezirk" };
  function searchIndex(q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    var out = [];
    if (isMap()) {
      pinsForSheet().forEach(function (p) {
        if ((p.name + " " + (p.title || "")).toLowerCase().indexOf(q) >= 0) out.push({ label: p.name, sub: (CFG.categories[p.category] || {}).label, pin: p });
      });
      if (S.vec && !S.sheet.blank) {
        S.vec.features.forEach(function (ft) {
          if (ft.name && ft.name.toLowerCase().indexOf(q) >= 0) out.push({ label: ft.name, sub: KIND_LABEL[ft.kind] || "", feature: ft });
        });
      }
      var gq = q.replace(/\s+/g, "");
      S.gridCells.forEach(function (c) {
        if (c.name.replace(/\s+/g, "").toLowerCase() === gq) out.push({ label: "Planquadrat " + c.name, sub: "Raster", cell: c });
      });
    }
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
    if (r.feature) {
      var hl = L.geoJSON(r.feature.f, { interactive: false, style: { color: "#ffb000", weight: 6, opacity: 0.9, fillOpacity: 0.15 }, pointToLayer: function (f, ll) { return L.circleMarker(ll, { radius: 14, color: "#ffb000", weight: 4, fillOpacity: 0 }); } }).addTo(S.map);
      if (r.feature.f.geometry.type === "Point") S.map.flyTo(r.feature.ll, Math.max(S.map.getZoom(), S.baseZoom + 1));
      else S.map.flyToBounds(hl.getBounds(), { padding: [60, 60], maxZoom: S.baseZoom + 2 });
      setTimeout(function () { S.map.removeLayer(hl); }, 2500);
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
    if (S.pick) { reportPick(e.latlng); return; }
    if (S.quiz && S.quiz.waiting) { quizAnswer(e.latlng); return; }
    if (S.ex && S.ex.selected) { exDrop(S.ex.selected, e.latlng); return; }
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

  // ------------------------------------------------------------------ Verschiebbare Panels (Quiz, Beschriften)
  // Die Karte wird jeweils im freien Bereich neben dem Panel eingepasst, damit nichts verdeckt ist.
  function panelOffset(panel) {
    var r = panel.getBoundingClientRect(), v = $("#viewer").getBoundingClientRect();
    return { x: r.left - v.left, y: r.top - v.top };
  }
  function placePanel(panel, x, y) {
    var v = $("#viewer");
    x = Math.max(4, Math.min(v.clientWidth - panel.offsetWidth - 4, x));
    y = Math.max(4, Math.min(v.clientHeight - panel.offsetHeight - 4, y));
    panel.style.width = panel.offsetWidth + "px";
    panel.style.left = x + "px"; panel.style.top = y + "px";
    panel.style.right = panel.style.bottom = "auto";
  }
  function resetPanel(panel, forget) {
    panel.style.left = panel.style.top = panel.style.right = panel.style.bottom = panel.style.width = "";
    if (forget) { S.panelPos[panel.id] = null; store.set("atlas:pos:" + panel.id, null); }
  }
  function savePanel(panel) {
    var o = panelOffset(panel), v = $("#viewer");
    S.panelPos[panel.id] = { fx: o.x / v.clientWidth, fy: o.y / v.clientHeight };
    store.set("atlas:pos:" + panel.id, S.panelPos[panel.id]);
  }
  function restorePanel(panel) {
    var pos = S.panelPos[panel.id] || store.get("atlas:pos:" + panel.id), v = $("#viewer");
    if (pos && typeof pos.fx === "number") { S.panelPos[panel.id] = pos; placePanel(panel, pos.fx * v.clientWidth, pos.fy * v.clientHeight); }
    else resetPanel(panel);
  }
  function makeDraggable(panel, onReset) {
    var handle = $(".panel-head", panel), drag = null;
    handle.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button, select")) return;
      var o = panelOffset(panel), v = $("#viewer").getBoundingClientRect();
      drag = { dx: e.clientX - v.left - o.x, dy: e.clientY - v.top - o.y };
      handle.setPointerCapture(e.pointerId);
      panel.classList.add("dragging");
      e.preventDefault();
    });
    handle.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var v = $("#viewer").getBoundingClientRect();
      placePanel(panel, e.clientX - v.left - drag.dx, e.clientY - v.top - drag.dy);
    });
    function end() {
      if (!drag) return;
      drag = null;
      panel.classList.remove("dragging");
      savePanel(panel);
    }
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("dblclick", function (e) { if (!e.target.closest("button")) { resetPanel(panel, true); onReset(); } });
    handle.addEventListener("keydown", function (e) {
      var st = e.shiftKey ? 60 : 20;
      var d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      if (!d) return;
      e.preventDefault();
      var o = panelOffset(panel);
      placePanel(panel, o.x + d[0], o.y + d[1]);
      savePanel(panel);
    });
  }

  function fitBeside(panel, b, animate, retried) {
    var map = S.map;
    if (!map || !b) return;
    map.invalidateSize();
    var vr = $("#viewer").getBoundingClientRect(), W = vr.width, H = vr.height, gap = 10;
    var top = $(".toolbar").getBoundingClientRect().bottom - vr.top + gap, bottom = gap;
    var se = $(".search");
    if (!se.hidden) {
      var sr = se.getBoundingClientRect();
      if (sr.top - vr.top < H / 2) top = Math.max(top, sr.bottom - vr.top + gap);
      else bottom = Math.max(bottom, vr.bottom - sr.top + gap);
    }
    var pr = panel.getBoundingClientRect();
    var P = { l: pr.left - vr.left - gap, r: pr.right - vr.left + gap, t: pr.top - vr.top - gap, b: pr.bottom - vr.top + gap };
    var full = { x0: gap, x1: W - gap, y0: top, y1: H - bottom };
    var cands = [
      { x0: full.x0, x1: full.x1, y0: full.y0, y1: Math.min(P.t, full.y1) },   // über dem Panel
      { x0: full.x0, x1: full.x1, y0: Math.max(P.b, full.y0), y1: full.y1 },   // darunter
      { x0: full.x0, x1: Math.min(P.l, full.x1), y0: full.y0, y1: full.y1 },   // links davon
      { x0: Math.max(P.r, full.x0), x1: full.x1, y0: full.y0, y1: full.y1 }    // rechts davon
    ];
    var z = map.getZoom();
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
      // Neben dem Panel ist zu wenig Platz: Panel an den Rand zurücksetzen und neu einpassen
      if (!retried && S.panelPos[panel.id]) { resetPanel(panel, true); return fitBeside(panel, b, animate, true); }
      best = full;
    }
    map.fitBounds(b, { paddingTopLeft: [best.x0, best.y0], paddingBottomRight: [W - best.x1, H - best.y1], animate: animate !== false });
  }

  // Während Quiz/Übung: weiter herauszoomen dürfen, Verschiebegrenzen aufheben
  function looseView() {
    S.map.setMinZoom(isPixel() || S.sheet.type !== "tiles" ? S.baseMinZoom - 3 : Math.max(1, S.baseMinZoom - 2));
    S.map.setMaxBounds(L.latLngBounds([]));
  }
  function restoreView() {
    S.home(false);
    if (S.map.getZoom() < S.baseMinZoom) S.map.setZoom(S.baseMinZoom, { animate: false });
    S.map.options.minZoom = S.baseMinZoom;
    S.map.fire("zoomlevelschange");
    if (S.baseMaxBounds) S.map.setMaxBounds(S.baseMaxBounds);
  }
  function focusBounds() {
    var b = sheetBounds();
    if (b) return b;
    var pts = pinsForSheet().map(pinLatLng);
    return pts.length ? L.latLngBounds(pts).pad(0.15) : S.map.getBounds();
  }
  function suppressLabels(on) {
    if (!S.vec) return;
    S.vec.suppress += on ? 1 : -1;
    if (S.vec.suppress < 0) S.vec.suppress = 0;
    applyVector();
  }

  // ------------------------------------------------------------------ Quiz „Orte finden“
  function quizSettings() {
    var o = {};
    [CFG.quiz, S.region && S.region.quiz, S.sheet && S.sheet.quiz].forEach(function (q) { if (q) Object.keys(q).forEach(function (k) { o[k] = q[k]; }); });
    return o;
  }
  function quizItems() {
    var qs = quizSettings(), items = [];
    if (qs.pins !== false) {
      pinsForSheet(true).forEach(function (p) {
        if (p.quiz !== false) items.push({ name: p.name, ll: pinLatLng(p), pin: p, q: p.quizQuestion });
      });
    }
    if (S.vec && qs.layers) {
      S.vec.features.forEach(function (ft) {
        if (qs.layers.indexOf(ft.layer) < 0 || ft.f.geometry.type !== "Point") return;
        var rk = ft.f.properties.rank;
        if (qs.minRank && rk != null && rk < qs.minRank) return;
        items.push({ name: ft.name, ll: ft.ll });
      });
    }
    return items;
  }

  function startQuiz() {
    var items = shuffle(quizItems());
    if (!items.length) { hint("Für dieses Kartenblatt gibt es keine Quiz-Orte.", 2500); return; }
    stopExercise(true);
    setDrawMode(null);
    if (S.drawOn) toggleDraw();
    S.map.closePopup();
    showPins(false);
    suppressLabels(true);
    if (S.drawLayer) S.map.removeLayer(S.drawLayer);
    var qs = quizSettings();
    S.quiz = { list: items.slice(0, qs.count || 8), i: 0, score: 0, marks: L.layerGroup().addTo(S.map) };
    looseView();
    $("#quiz").hidden = false;
    restorePanel($("#quiz"));
    quizAsk();
    updateToolbar();
  }

  function quizAsk() {
    var q = S.quiz, it = q.list[q.i];
    q.marks.clearLayers();
    q.waiting = true;
    var tpl = it.q || quizSettings().prompt || "Wo liegt {name}? Klicke auf die Karte.";
    var parts = tpl.split("{name}");
    var qe = $("#quiz-question");
    qe.innerHTML = "";
    parts.forEach(function (t, i) {
      if (i) qe.appendChild(el("strong", { text: it.name }));
      qe.appendChild(document.createTextNode(t));
    });
    $("#quiz-feedback").textContent = ""; $("#quiz-feedback").className = "quiz-feedback";
    $("#quiz-score").textContent = "Frage " + (q.i + 1) + "/" + q.list.length + " · " + q.score + " Punkte";
    $("#quiz-next").hidden = true;
    fitBeside($("#quiz"), focusBounds(), q.i > 0); // erste Frage ohne Animation
  }

  function quizTolerance() {   // Pixel (eigene Bildkarte) bzw. Meter
    var qs = quizSettings();
    if (isPixel()) return S.sheet.quizTolerance || Math.max(S.sheet.width, S.sheet.height) * 0.04;
    return (qs.toleranceKm || 8) * 1000;
  }

  function quizAnswer(ll) {
    var q = S.quiz, it = q.list[q.i], target = it.ll;
    q.waiting = false;
    var d = isPixel() ? Math.hypot(ll.lat - target.lat, ll.lng - target.lng) : S.map.distance(ll, target);
    var ok = d <= quizTolerance();
    if (ok) q.score++;
    var dist = canMeasure() ? fmtLen(isPixel() ? d * S.sheet.metersPerPixel : d) : null;
    L.circleMarker(ll, { radius: 7, color: "#fff", weight: 2, fillColor: ok ? "#2e8540" : "#b3261e", fillOpacity: 1 }).addTo(q.marks);
    L.polyline([ll, target], { color: "#1f2328", weight: 2, dashArray: "5 6" }).addTo(q.marks);
    var mk = it.pin ? L.marker(target, { icon: pinIcon(it.pin, "found") }) : L.circleMarker(target, { radius: 9, color: "#fff", weight: 3, fillColor: "#ffb000", fillOpacity: 1 });
    mk.addTo(q.marks).bindTooltip(it.name, { permanent: true, direction: "right" });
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

  function stopQuiz(silent) {
    if (!S.quiz) return;
    if (S.map) {
      S.map.removeLayer(S.quiz.marks);
      if (!silent) restoreView();
      if (S.drawLayer) S.drawLayer.addTo(S.map);
      showPins(true);
      suppressLabels(false);
    }
    S.quiz = null;
    $("#quiz").hidden = true;
    updateToolbar();
  }

  // ------------------------------------------------------------------ Beschriftungsübung (stumme Karte)
  var EX_TOL_KM = { places: 6, peaks: 6, regions: 22, labels: 30, rivers: 4, lakes: 2, districts: 1.5, pins: 8 };

  function exTargets(set) {
    var out = [];
    if (set.source === "pins") {
      pinsForSheet(true).forEach(function (p) { out.push({ name: p.name, kind: "pins", type: "point", ll: pinLatLng(p) }); });
      return out;
    }
    if (!S.vec) return out;
    var ids = set.layers || (set.layer ? [set.layer] : []);
    S.vec.features.forEach(function (ft) {
      if (ids.indexOf(ft.layer) < 0 || !ft.name) return;
      var p = ft.f.properties || {};
      if (set.minRank && p.rank != null && p.rank < set.minRank) return;
      if (ft.kind === "districts" && p.city && !set.cities) return;
      if (set.names && set.names.indexOf(ft.name) < 0) return;
      var g = ft.f.geometry, type = g.type === "Point" ? "point" : /Line/.test(g.type) ? "line" : "area";
      out.push({ name: ft.name, kind: ft.kind, type: type, ll: ft.ll, g: g, f: ft.f });
    });
    return out;
  }

  function exHit(t, ll) {
    if (isPixel()) {
      var tolPx = S.sheet.quizTolerance || Math.max(S.sheet.width, S.sheet.height) * 0.04;
      return Math.hypot(ll.lat - t.ll.lat, ll.lng - t.ll.lng) <= tolPx;
    }
    var tol = ((S.sheet.exercise && S.sheet.exercise.toleranceKm) || EX_TOL_KM[t.kind] || 6) * 1000;
    if (t.type === "point") return S.map.distance(ll, t.ll) <= tol;
    var k = Math.cos(ll.lat * Math.PI / 180), P = projM(ll, k);
    if (t.type === "line") {
      var best = Infinity;
      geomLines(t.g).forEach(function (line) {
        for (var i = 1; i < line.length; i++) {
          var A = projM([line[i - 1][1], line[i - 1][0]], k), B = projM([line[i][1], line[i][0]], k);
          var dx = B[0] - A[0], dy = B[1] - A[1], len = dx * dx + dy * dy || 1;
          var u = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / len));
          best = Math.min(best, Math.hypot(A[0] + u * dx - P[0], A[1] + u * dy - P[1]));
        }
      });
      return best <= tol;
    }
    // Fläche: Punkt innerhalb (gerade/ungerade über alle Ringe) oder knapp daneben (z. B. kleine Seen)
    var inside = false, near = Infinity;
    geomRings(t.g).forEach(function (ring) {
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > ll.lat) !== (yj > ll.lat) && ll.lng < (xj - xi) * (ll.lat - yi) / (yj - yi) + xi) inside = !inside;
        var A = projM([yj, xj], k), B = projM([yi, xi], k), dx = B[0] - A[0], dy = B[1] - A[1], len = dx * dx + dy * dy || 1;
        var u = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / len));
        near = Math.min(near, Math.hypot(A[0] + u * dx - P[0], A[1] + u * dy - P[1]));
      }
    });
    return inside || near <= tol;
  }

  function exSets() {
    var ex = S.sheet && S.sheet.exercise;
    if (!ex) return [];
    return (ex.sets || []).filter(function (s) { return exTargets(s).length; });
  }

  function startExercise() {
    var sets = exSets();
    if (!sets.length) { hint("Für dieses Kartenblatt ist keine Beschriftungsübung eingerichtet.", 2500); return; }
    stopQuiz(true);
    setDrawMode(null);
    if (S.drawOn) toggleDraw();
    S.map.closePopup();
    showPins(false);
    suppressLabels(true);
    if (S.drawLayer) S.map.removeLayer(S.drawLayer);
    var sel = $("#ex-set");
    sel.innerHTML = "";
    sets.forEach(function (s, i) { sel.appendChild(el("option", { value: String(i), text: s.label + " (" + exTargets(s).length + ")" })); });
    S.ex = { sets: sets, marks: L.layerGroup().addTo(S.map) };
    looseView();
    $("#exercise").hidden = false;
    restorePanel($("#exercise"));
    exLoad(0);
    updateToolbar();
  }

  function exLoad(i) {
    var ex = S.ex, set = ex.sets[i];
    ex.set = set; ex.items = shuffle(exTargets(set)); ex.ok = 0; ex.wrong = 0; ex.solved = false; ex.selected = null;
    ex.marks.clearLayers();
    // Ebenen der Übung einblenden (z. B. Bezirksgrenzen, die sonst ausgeblendet sind)
    if (S.vec) {
      (set.layers || (set.layer ? [set.layer] : [])).forEach(function (id) { if (S.vec.layers[id]) S.vec.layers[id].on = true; });
      applyVector(); buildLayerMenu();
    }
    $("#ex-set").value = String(i);
    var box = $("#ex-chips");
    box.innerHTML = "";
    ex.items.forEach(function (t) {
      var chip = el("button", { class: "chip", type: "button", text: t.name });
      chip.target = t; t.chip = chip; t.tries = 0;
      setupChip(chip);
      box.appendChild(chip);
    });
    $("#ex-feedback").textContent = ""; $("#ex-feedback").className = "ex-feedback";
    exScore();
    fitBeside($("#exercise"), focusBounds(), false);
  }

  function exScore() {
    var ex = S.ex;
    $("#ex-score").textContent = ex.ok + "/" + ex.items.length + (ex.wrong ? " · " + ex.wrong + " Fehler" : "");
  }

  function exSelect(chip) {
    var ex = S.ex;
    if (ex.selected) ex.selected.classList.remove("selected");
    ex.selected = chip && chip !== ex.selected ? chip : null;
    if (ex.selected) { ex.selected.classList.add("selected"); hint("„" + chip.target.name + "“: Tippe jetzt auf die richtige Stelle in der Karte.", 3000); }
  }

  function exDrop(chip, ll) {
    var ex = S.ex, t = chip.target;
    if (!ex || ex.solved) return;
    hint(null);
    var fb = $("#ex-feedback");
    if (exHit(t, ll)) {
      ex.ok++;
      exMark(t, "ex-ok");
      chip.remove();
      if (ex.selected === chip) ex.selected = null;
      fb.className = "ex-feedback ok";
      fb.textContent = "Richtig: " + t.name;
      if (ex.ok === ex.items.length) {
        fb.textContent = "Geschafft! Alle " + ex.items.length + " richtig beschriftet" + (ex.wrong ? " (" + ex.wrong + " Fehlversuche)." : " – ohne Fehler!");
      }
    } else {
      ex.wrong++; t.tries++;
      chip.classList.remove("shake"); void chip.offsetWidth; chip.classList.add("shake", "wrong");
      setTimeout(function () { chip.classList.remove("wrong"); }, 900);
      fb.className = "ex-feedback no";
      var cell = t.tries >= 2 && gridCellOf(t.ll);
      fb.textContent = "Nicht ganz – „" + t.name + "“ liegt woanders." + (cell ? " Tipp: Planquadrat " + cell + "." : "");
      if (cell && S.gridLayer && !S.map.hasLayer(S.gridLayer)) toggleGrid();
    }
    exScore();
  }

  function exMark(t, cls) {
    var ex = S.ex;
    if (t.type === "line" || t.type === "area") {
      L.geoJSON(t.f, { interactive: false, style: { color: cls === "ex-ok" ? "#2e8540" : "#8a8f96", weight: t.type === "line" ? 5 : 2.5, opacity: 0.8, fillOpacity: 0.08 } }).addTo(ex.marks);
    }
    L.marker(t.ll, { interactive: false, keyboard: false, icon: labelIcon("ex-label " + cls, "<span>" + esc(t.name) + "</span>") }).addTo(ex.marks);
  }

  function exSolve() {
    var ex = S.ex;
    if (!ex || ex.solved) return;
    ex.solved = true;
    ex.items.forEach(function (t) { if (t.chip && t.chip.isConnected) { exMark(t, "ex-solution"); t.chip.disabled = true; } });
    $("#ex-feedback").className = "ex-feedback";
    $("#ex-feedback").textContent = "Lösung: grau = noch nicht beschriftet. Ergebnis: " + ex.ok + " von " + ex.items.length + ".";
  }

  function setupChip(chip) {
    var start = null, ghost = null;
    chip.addEventListener("pointerdown", function (e) {
      if (chip.disabled) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      chip.setPointerCapture(e.pointerId);
    });
    chip.addEventListener("pointermove", function (e) {
      if (!start) return;
      if (!ghost && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
        ghost = el("div", { class: "chip ghost", text: chip.target.name });
        document.body.appendChild(ghost);
        chip.classList.add("dragging");
      }
      if (ghost) { ghost.style.left = e.clientX + "px"; ghost.style.top = e.clientY + "px"; }
    });
    function end(e, cancel) {
      if (!start) return;
      var wasDrag = !!ghost;
      if (ghost) { ghost.remove(); ghost = null; chip.classList.remove("dragging"); }
      start = null;
      if (cancel) return;
      if (!wasDrag) { exSelect(chip); return; }
      var mapEl = $("#map"), r = mapEl.getBoundingClientRect();
      var under = document.elementFromPoint(e.clientX, e.clientY);
      if (under && mapEl.contains(under) && !under.closest(".panel")) {
        exDrop(chip, S.map.containerPointToLatLng(L.point(e.clientX - r.left, e.clientY - r.top)));
      }
    }
    chip.addEventListener("pointerup", function (e) { end(e, false); });
    chip.addEventListener("pointercancel", function (e) { end(e, true); });
    chip.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); exSelect(chip); } });
    chip.addEventListener("click", function (e) { e.preventDefault(); });
  }

  function stopExercise(silent) {
    if (!S.ex) return;
    if (S.map) {
      S.map.removeLayer(S.ex.marks);
      if (!silent) restoreView();
      if (S.drawLayer) S.drawLayer.addTo(S.map);
      showPins(true);
      suppressLabels(false);
    }
    S.ex = null;
    $("#exercise").hidden = true;
    updateToolbar();
  }

  // ------------------------------------------------------------------ Bearbeitungsmodus (?edit=1) und Editor-Vorschau
  function coordsOf(ll) {
    return isPixel() ? { x: Math.round(ll.lng), y: Math.round(S.sheet.height - ll.lat) } : { lat: Math.round(ll.lat * 1e5) / 1e5, lng: Math.round(ll.lng * 1e5) / 1e5 };
  }
  function showCoords(ll) {
    var c = coordsOf(ll);
    var snippet = isPixel() ? "x: " + c.x + ", y: " + c.y : "lat: " + c.lat + ", lng: " + c.lng;
    var input = el("input", { value: snippet, readonly: "", style: "width:100%;font:inherit;padding:4px" });
    L.popup().setLatLng(ll).setContent(el("div", {}, [el("strong", { text: "Koordinaten für die Konfiguration" }), input])).openOn(S.map);
    setTimeout(function () { input.select(); }, 50);
    if (navigator.clipboard) navigator.clipboard.writeText(snippet).catch(function () {});
  }
  function reportPick(ll) {
    S.pick = false;
    $("#viewer").classList.remove("picking");
    hint(null);
    post({ type: "atlas:picked", region: S.region.id, sheet: S.sheet.id, coords: coordsOf(ll) });
  }

  function onMessage(e) {
    if (e.source !== window.parent) return;
    var m = e.data || {};
    if (m.type === "atlas:config") {
      CFG = m.config;
      Object.keys(ASSETS).forEach(function (k) { if (/^blob:/.test(ASSETS[k])) URL.revokeObjectURL(ASSETS[k]); });
      ASSETS = {};
      Object.keys(m.assets || {}).forEach(function (k) {
        ASSETS[k] = URL.createObjectURL(m.assets[k]);
        // im Editor erzeugte Kartendaten: beim nächsten Gebrauch neu laden
        var dm = k.match(/^data\/(.+)\.js$/);
        if (dm) delete DATA[dm[1]];
      });
      if (!CFG || !CFG.regions || !CFG.regions.length) { document.title = "Keine Regionen"; return; }
      if (!S.inited) { init(); return; }
      applyTheme();
      buildRegions();
      S.region = null; S.sheet = null;
      route();
    } else if (m.type === "atlas:pick") {
      if (!S.map) { post({ type: "atlas:picked", error: "Dieses Kartenblatt hat keine Karte." }); return; }
      S.pick = true;
      $("#viewer").classList.add("picking");
      hint("Klicke auf die Karte, um die Position zu setzen (Esc bricht ab).");
    } else if (m.type === "atlas:getView") {
      if (!S.map) return;
      var b = S.map.getBounds(), c = S.map.getCenter();
      post({ type: "atlas:view", center: [c.lat, c.lng], zoom: Math.round(S.map.getZoom()),
        bounds: [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]] });
    } else if (m.type === "atlas:goto") {
      location.hash = hashFor(m.region, m.sheet);
    }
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
    var map = isMap(), busy = !!(S.quiz || S.ex);
    var set = function (a, opts) {
      var b = $('.tb[data-action="' + a + '"]');
      if (!b) return;
      if ("disabled" in opts) b.disabled = opts.disabled;
      if ("pressed" in opts) b.setAttribute("aria-pressed", String(opts.pressed));
      if ("hidden" in opts) b.hidden = opts.hidden;
    };
    set("zoomin", { disabled: !map }); set("zoomout", { disabled: !map });
    set("pins", { disabled: !map || !pinsForSheet().length || busy });
    set("layers", { hidden: !S.vec, disabled: !S.vec });
    set("grid", { disabled: !map || !S.gridLayer, pressed: !!(S.map && S.gridLayer && S.map.hasLayer(S.gridLayer)) });
    set("draw", { disabled: !map || busy, pressed: S.drawOn && map });
    set("quiz", { disabled: !map || !quizItems().length, pressed: !!S.quiz });
    set("exercise", { hidden: !(S.sheet && S.sheet.exercise), disabled: !map || !exSets().length, pressed: !!S.ex });
    if (!map) { $("#drawbar").hidden = true; }
    else $("#drawbar").hidden = !S.drawOn;
    $(".search").hidden = !map;
  }

  function onAction(a) {
    switch (a) {
      case "home":
        if (S.quiz) fitBeside($("#quiz"), focusBounds());
        else if (S.ex) fitBeside($("#exercise"), focusBounds());
        else if (S.home) S.home();
        break;
      case "zoomin": S.map.zoomIn(); break;
      case "zoomout": S.map.zoomOut(); break;
      case "pins": $("#layer-menu").hidden = true; $("#pin-menu").hidden = !$("#pin-menu").hidden; break;
      case "layers": $("#pin-menu").hidden = true; $("#layer-menu").hidden = !$("#layer-menu").hidden; break;
      case "grid": toggleGrid(); break;
      case "draw": toggleDraw(); break;
      case "quiz": if (S.quiz) stopQuiz(); else startQuiz(); break;
      case "quiz-close": stopQuiz(); break;
      case "exercise": if (S.ex) stopExercise(); else startExercise(); break;
      case "exercise-close": stopExercise(); break;
      case "legend": if ($("#legend").classList.contains("open")) closeLegend(); else openLegend(); break;
      case "legend-close": closeLegend(); break;
      case "fullscreen": toggleFullscreen(); break;
      case "print": window.print(); break;
      case "lightbox-close": $("#lightbox").hidden = true; break;
    }
  }

  function applyTheme() {
    var t = CFG.theme || {};
    if (t.accent) document.documentElement.style.setProperty("--accent", t.accent);
    else document.documentElement.style.removeProperty("--accent");
    document.title = CFG.title || "Interaktiver Atlas";
    $("#app-title").textContent = CFG.title || "Interaktiver Atlas";
    $("#app-subtitle").textContent = CFG.subtitle || "";
  }

  // ------------------------------------------------------------------ Start
  function init() {
    S.inited = true;
    CFG.categories = CFG.categories || {};
    CFG.icons = CFG.icons || { info: { symbol: "i", label: "Wissen" }, frage: { symbol: "?", label: "Rätsel" }, tipp: { symbol: "!", label: "Tipp" } };
    applyTheme();
    if (params.get("embed") === "1" || params.get("nonav") === "1") $("#app").classList.add("embed");
    if (params.get("region") && !location.hash) location.hash = hashFor(params.get("region"), params.get("sheet"));

    buildRegions();
    buildDrawbar();
    setupFreehand();
    makeDraggable($("#quiz"), function () { if (S.quiz) fitBeside($("#quiz"), focusBounds()); });
    makeDraggable($("#exercise"), function () { if (S.ex) fitBeside($("#exercise"), focusBounds()); });

    document.addEventListener("click", function (e) {
      var b = e.target.closest("[data-action]");
      if (b) { onAction(b.dataset.action); return; }
      if (!e.target.closest(".tb-group")) { $("#pin-menu").hidden = true; $("#layer-menu").hidden = true; }
      if (!e.target.closest(".search")) $("#search-results").hidden = true;
      if (e.target.id === "lightbox") $("#lightbox").hidden = true;
    });
    $("#quiz-next").addEventListener("click", function () {
      if (S.quiz && S.quiz.done) { stopQuiz(true); startQuiz(); } else quizNext();
    });
    $("#ex-set").addEventListener("change", function () { exLoad(+this.value); });
    $("#ex-solve").addEventListener("click", exSolve);
    $("#ex-restart").addEventListener("click", function () { exLoad(+$("#ex-set").value); });
    $("#search").addEventListener("input", runSearch);
    $("#search").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && runSearch.results && runSearch.results.length) goTo(runSearch.results[0]);
      if (e.key === "Escape") { $("#search-results").hidden = true; }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (S.pick) { S.pick = false; $("#viewer").classList.remove("picking"); hint(null); post({ type: "atlas:picked", cancelled: true }); return; }
      if (!$("#lightbox").hidden) { $("#lightbox").hidden = true; return; }
      if (S.temp) { finishShape(); return; }
      if (S.ex && S.ex.selected) { exSelect(null); return; }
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
      if (S.quiz) restorePanel($("#quiz"));
      if (S.ex) restorePanel($("#exercise"));
    });
    if (EDIT) hint("Bearbeitungsmodus: Klicke in die Karte, um Koordinaten für neue Pins zu erhalten.", 6000);
    route();
  }

  if (PREVIEW) {
    window.addEventListener("message", onMessage);
    post({ type: "atlas:ready" });
    return;
  }
  if (!CFG || !CFG.regions || !CFG.regions.length) {
    document.body.textContent = "Keine Konfiguration gefunden (config/atlas-config.js).";
    return;
  }
  init();
})();
