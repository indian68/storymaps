/*
 * Atlas-Editor: Inhalte des Interaktiven Atlas im Browser bearbeiten.
 * - lädt config/atlas-config.js als Ausgangspunkt (oder den gespeicherten Entwurf)
 * - Vorschau: index.html?preview=1 im iframe, Austausch per postMessage
 * - hochgeladene Bilder liegen im Browser (IndexedDB) unter assets/uploads/…
 * - Export: atlas-config.js, Änderungspaket (ZIP) oder Komplettpaket (ZIP)
 */
(function () {
  "use strict";

  const $ = (s, r) => (r || document).querySelector(s);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  window.ATLAS_DATA = window.ATLAS_DATA || {};
  const DATA = window.ATLAS_DATA;
  const BASE = window.ATLAS_CONFIG ? clone(window.ATLAS_CONFIG) : { title: "Interaktiver Atlas", categories: {}, regions: [] };
  const DRAFT_KEY = "atlas-editor:draft";
  const DEFAULT_ICONS = { info: { symbol: "i", label: "Wissen" }, frage: { symbol: "?", label: "Rätsel" }, tipp: { symbol: "!", label: "Tipp" } };

  const TILE_PRESETS = {
    "basemap": { label: "basemap.at – Verwaltungsgrundkarte", url: "https://mapsneu.wien.gv.at/basemap/geolandbasemap/normal/google3857/{z}/{y}/{x}.png", attribution: 'Grundkarte: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)', maxZoom: 18 },
    "basemap-grau": { label: "basemap.at – grau", url: "https://mapsneu.wien.gv.at/basemap/bmapgrau/normal/google3857/{z}/{y}/{x}.png", attribution: 'Grundkarte: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)', maxZoom: 18 },
    "basemap-ortho": { label: "basemap.at – Luftbild", url: "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg", attribution: 'Orthofoto: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)', maxZoom: 19 },
    "osm": { label: "OpenStreetMap", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>', maxZoom: 19 },
    "opentopo": { label: "OpenTopoMap (Gelände)", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", attribution: 'Kartendaten: &copy; OpenStreetMap-Mitwirkende, SRTM · Darstellung: &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC BY-SA)', maxZoom: 17 }
  };
  const TYPE_LABELS = { vector: "Vektorkarte (Kartendaten mit Ebenen)", image: "Eigene Karte als Bild", tiles: "Online-Karte (Kacheln)", picture: "Bild mit Lupe" };
  const RANKS = [["", "alle"], ["2", "ab Bezirkshauptort"], ["3", "nur Landeshauptstadt"]];

  let cfg, sel = { t: "general" }, files = {}, objUrls = {};
  let frame, frameReady = false, preview = { region: null, sheet: null };
  let pickCb = null, viewCb = null, saveT = null, sendT = null;

  // ------------------------------------------------------------------ Hilfen
  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach((c) => { if (c) n.append(c); });
    return n;
  }
  function slug(s) {
    return String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "eintrag";
  }
  function uniqueId(base, taken) {
    let id = slug(base), i = 2;
    while (taken.includes(id)) id = slug(base) + "-" + i++;
    return id;
  }
  function setOpt(obj, key, v) { if (v === "" || v === undefined || v === null || (typeof v === "number" && isNaN(v))) delete obj[key]; else obj[key] = v; }
  function region() { return cfg.regions[sel.r]; }
  function sheet() { return region().sheets[sel.s]; }
  function pin() { return region().pins[sel.p]; }
  function resolve(path) {
    if (!path) return "";
    if (files[path]) return objUrls[path] || (objUrls[path] = URL.createObjectURL(files[path]));
    return path;
  }
  function armed(btn, label, confirmLabel, action) {
    btn.addEventListener("click", () => {
      if (btn.dataset.armed) { action(); return; }
      btn.dataset.armed = "1"; btn.textContent = confirmLabel;
      setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = label; } }, 4000);
    });
    return btn;
  }
  function download(blob, name) {
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // ------------------------------------------------------------------ Speicher (Entwurf + Bilder)
  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } }
  };
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      try {
        const r = indexedDB.open("atlas-editor", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("files");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  async function idb(mode, fn) {
    try {
      const d = await db();
      return await new Promise((res, rej) => {
        const tx = d.transaction("files", mode), st = tx.objectStore("files");
        const out = fn(st);
        tx.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
        tx.onerror = () => rej(tx.error);
      });
    } catch (e) { return null; }
  }
  const idbPut = (k, v) => idb("readwrite", (st) => st.put(v, k));
  const idbDel = (k) => idb("readwrite", (st) => st.delete(k));
  const idbClear = () => idb("readwrite", (st) => st.clear());
  async function idbAll() {
    const out = {};
    await idb("readonly", (st) => {
      const req = st.openCursor();
      req.onsuccess = () => { const c = req.result; if (c) { out[c.key] = c.value; c.continue(); } };
      return null;
    });
    return out;
  }

  function touch(treeToo) {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      const ok = ls.set(DRAFT_KEY, { saved: Date.now(), cfg });
      $("#ed-status").textContent = ok ? "Entwurf gespeichert · " + new Date().toLocaleTimeString("de-AT", { hour: "2-digit", minute: "2-digit" }) : "Entwurf konnte im Browser nicht gespeichert werden – bitte exportieren.";
    }, 300);
    clearTimeout(sendT);
    sendT = setTimeout(sendConfig, 350);
    if (treeToo) renderTree();
  }

  // ------------------------------------------------------------------ Vorschau
  function sendConfig() {
    if (!frameReady || !cfg) return;
    frame.contentWindow.postMessage({ type: "atlas:config", config: clone(cfg), assets: Object.assign({}, files) }, "*");
  }
  function gotoPreview(regionId, sheetId) {
    if (!frameReady) return;
    if (preview.region === regionId && (!sheetId || preview.sheet === sheetId)) return;
    frame.contentWindow.postMessage({ type: "atlas:goto", region: regionId, sheet: sheetId }, "*");
  }
  function georefFit(o) { return o && o.georef && window.AtlasGeoref ? window.AtlasGeoref.fit(o.georef.points) : null; }
  function isPixelSheet(sh) { return sh.type === "image" && !sh.bounds && !georefFit(sh); }
  function pinFits(p, sh) {
    if (!sh || sh.type === "picture") return false;
    if (p.sheets && p.sheets.length && !p.sheets.includes(sh.id)) return false;
    const pixel = isPixelSheet(sh);
    const hasGeo = typeof p.lat === "number", hasPx = typeof p.x === "number";
    if (!hasGeo && !hasPx) return true; // noch ohne Position: auf dem angezeigten Blatt setzen
    return pixel ? hasPx : hasGeo;
  }
  function syncPreview() {
    if (!frameReady || sel.r === undefined || !region()) return;
    const r = region();
    if (sel.t === "sheet") gotoPreview(r.id, sheet().id);
    else if (sel.t === "pin") {
      const cur = r.id === preview.region && r.sheets.find((s) => s.id === preview.sheet);
      if (cur && pinFits(pin(), cur)) return;
      const sh = r.sheets.find((s) => pinFits(pin(), s));
      if (sh) gotoPreview(r.id, sh.id);
    } else if (sel.t === "region" && preview.region !== r.id) gotoPreview(r.id, r.sheets[0] && r.sheets[0].id);
  }
  window.addEventListener("message", (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data || {};
    if (m.type === "atlas:ready") { frameReady = true; sendConfig(); setTimeout(syncPreview, 400); }
    else if (m.type === "atlas:route") { preview.region = m.region; preview.sheet = m.sheet; }
    else if (m.type === "atlas:picked" && pickCb) { const cb = pickCb; pickCb = null; cb(m); }
    else if (m.type === "atlas:view" && viewCb) { const cb = viewCb; viewCb = null; cb(m); }
  });

  // ------------------------------------------------------------------ Navigation (Baum)
  function renderTree() {
    const ul = $("#tree");
    ul.innerHTML = "";
    const node = (label, s, extra) => {
      const cur = s.t === sel.t && s.r === sel.r && s.s === sel.s && s.p === sel.p && s.k === sel.k;
      return h("li", {}, [h("button", { class: "tn " + (extra && extra.cls || ""), type: "button", "aria-current": cur ? "true" : "false",
        onclick: () => select(s) }, [extra && extra.dot ? h("span", { class: "dot", style: "background:" + extra.dot }) : null, label, extra && extra.small ? h("small", { text: extra.small }) : null])]);
    };
    const head = (txt, addLabel, onAdd) => h("li", { class: "tree-h" }, [txt, onAdd ? h("button", { class: "tadd", type: "button", text: addLabel, onclick: onAdd }) : null]);
    ul.append(head("Atlas"));
    ul.append(node("Allgemein", { t: "general" }));
    ul.append(node("Kategorien", { t: "categories" }, { small: String(Object.keys(cfg.categories || {}).length) }));
    ul.append(head("Kartendaten", "+ Import", () => select({ t: "dataset", k: null })));
    Object.keys(DATA).forEach((k) => ul.append(node(DATA[k].name || k, { t: "dataset", k }, { small: files["data/" + k + ".js"] ? "eigene" : "mitgeliefert" })));
    ul.append(head("Regionen", "+ Region", addRegion));
    cfg.regions.forEach((r, ri) => {
      ul.append(node(r.name || "(ohne Namen)", { t: "region", r: ri }, { cls: "region" }));
      if (sel.r !== ri) return;
      const sub = h("ul");
      sub.append(head("Kartenblätter", "+ Blatt", addSheet));
      r.sheets.forEach((s, si) => sub.append(node(s.label || s.id, { t: "sheet", r: ri, s: si }, { small: { vector: "Vektor", image: "Bild", tiles: "online", picture: "Lupe" }[s.type] })));
      sub.append(head("Pins (" + (r.pins || []).length + ")", "+ Pin", addPin));
      (r.pins || []).forEach((p, pi) => {
        const noPos = typeof p.lat !== "number" && typeof p.x !== "number";
        sub.append(node(p.name || "(ohne Namen)", { t: "pin", r: ri, p: pi }, { dot: (cfg.categories[p.category] || {}).color || "#999", small: noPos ? "⚠ keine Position" : "" }));
      });
      ul.lastChild.append(sub);
    });
    ul.append(head("Fertigstellen"));
    ul.append(node("Prüfen & Exportieren", { t: "export" }, { small: validate().length ? "⚠ " + validate().length : "" }));
  }

  function select(s) {
    sel = s;
    pickCb = null;
    renderTree();
    renderForm();
    syncPreview();
  }

  // ------------------------------------------------------------------ Formular-Bausteine
  function field(label, input, help) {
    return h("label", { class: "f" }, [h("span", { text: label }), input, help ? h("small", { text: help }) : null]);
  }
  function fText(label, obj, key, o = {}) {
    const inp = h(o.area ? "textarea" : "input", { type: o.area ? null : (o.num ? "number" : "text"), placeholder: o.ph, step: o.step, min: o.min });
    inp.value = obj[key] === undefined ? "" : obj[key];
    inp.addEventListener("input", () => {
      let v = inp.value;
      if (o.num) v = v === "" ? undefined : Number(v);
      if (o.required) obj[key] = v; else setOpt(obj, key, v);
      if (o.onchange) o.onchange(v);
      touch(o.tree);
    });
    return field(label, inp, o.help);
  }
  function fCheck(label, get, set, help) {
    const cb = h("input", { type: "checkbox" });
    cb.checked = !!get();
    cb.addEventListener("change", () => { set(cb.checked); touch(); });
    return h("label", { class: "check", title: help }, [cb, label]);
  }
  function fSelect(label, options, get, set, help) {
    const s = h("select");
    options.forEach(([v, l]) => s.append(h("option", { value: v, text: l })));
    s.value = get() === undefined ? "" : String(get());
    s.addEventListener("change", () => { set(s.value); touch(true); });
    return label ? field(label, s, help) : s;
  }
  function fColor(label, get, set) {
    const c = h("input", { type: "color" });
    c.value = get() || "#1f5f99";
    c.addEventListener("input", () => { set(c.value); touch(true); });
    return field(label, c);
  }
  function fImage(label, obj, key, o = {}) {
    const thumb = h("div", { class: "thumb" });
    const inp = h("input", { type: "text", placeholder: "assets/…/bild.jpg" });
    const show = () => { thumb.style.backgroundImage = obj[key] ? "url('" + resolve(obj[key]) + "')" : "none"; };
    inp.value = obj[key] || "";
    inp.addEventListener("input", () => { setOpt(obj, key, inp.value.trim()); show(); touch(); });
    const up = h("button", { class: "ebtn small ghost", type: "button", text: "Bild hochladen …", onclick: () => pickFile(async (file) => {
      const path = await storeUpload(file);
      obj[key] = path; inp.value = path; show();
      if (o.onImage) {
        const img = new Image();
        img.onload = () => { o.onImage(img.naturalWidth, img.naturalHeight); touch(); };
        img.src = resolve(path);
      }
      touch(true);
    }) });
    const rm = h("button", { class: "ebtn small ghost", type: "button", text: "Entfernen", onclick: () => { delete obj[key]; inp.value = ""; show(); touch(); } });
    show();
    return h("div", { class: "f" }, [h("span", { text: label }), h("div", { class: "imgf" }, [thumb, h("div", { class: "col" }, [inp, h("div", { class: "actions", style: "margin:0" }, [up, rm])])]), o.help ? h("small", { text: o.help }) : null]);
  }
  function pickFile(cb) {
    const inp = $("#file-upload");
    inp.value = "";
    inp.onchange = () => { if (inp.files[0]) cb(inp.files[0]); };
    inp.click();
  }
  async function storeUpload(file) {
    const ext = (file.name.match(/\.[a-z0-9]+$/i) || [".png"])[0].toLowerCase();
    const base = slug(file.name.replace(/\.[^.]+$/, ""));
    const path = "assets/uploads/" + base + ext;
    if (objUrls[path]) { URL.revokeObjectURL(objUrls[path]); delete objUrls[path]; }
    files[path] = file;
    await idbPut(path, file);
    return path;
  }
  function moveButtons(list, idx, onMoved) {
    const mv = (d) => () => {
      const j = idx + d;
      if (j < 0 || j >= list.length) return;
      [list[idx], list[j]] = [list[j], list[idx]];
      onMoved(j); touch(true);
    };
    return [h("button", { class: "ebtn small ghost", type: "button", text: "▲ nach oben", onclick: mv(-1), disabled: idx === 0 }),
      h("button", { class: "ebtn small ghost", type: "button", text: "▼ nach unten", onclick: mv(1), disabled: idx === list.length - 1 })];
  }

  // ------------------------------------------------------------------ Formulare
  function renderForm() {
    const f = $("#form");
    f.innerHTML = "";
    const forms = { general: formGeneral, categories: formCategories, dataset: formDataset, region: formRegion, sheet: formSheet, pin: formPin, export: formExport };
    (forms[sel.t] || formGeneral)(f);
    f.scrollTop = 0;
  }

  function formGeneral(f) {
    cfg.theme = cfg.theme || {};
    cfg.quiz = cfg.quiz || {};
    f.append(h("h2", { text: "Allgemein" }), h("p", { class: "lead", text: "Titel, Farbe und Grundeinstellungen des Atlas." }));
    f.append(fText("Titel", cfg, "title", { required: true }));
    f.append(fText("Untertitel", cfg, "subtitle"));
    f.append(fColor("Akzentfarbe", () => cfg.theme.accent, (v) => { cfg.theme.accent = v; }));
    f.append(fCheck("Pins beim Öffnen sichtbar", () => cfg.pinsVisibleByDefault !== false, (v) => { cfg.pinsVisibleByDefault = v; }));
    f.append(h("h3", { text: "Quiz „Orte finden“ – Standard" }));
    f.append(h("div", { class: "grid2" }, [fText("Fragen pro Runde", cfg.quiz, "count", { num: true, min: 1, ph: "8" }), fText("Toleranz (km)", cfg.quiz, "toleranceKm", { num: true, min: 0.5, step: 0.5, ph: "8" })]));
    f.append(fText("Fragetext", cfg.quiz, "prompt", { ph: "Wo liegt {name}? Klicke auf die Karte.", help: "{name} wird durch den Ortsnamen ersetzt. Pro Pin und Kartenblatt änderbar." }));
    f.append(h("h3", { text: "Pin-Symbole" }));
    cfg.icons = cfg.icons || clone(DEFAULT_ICONS);
    Object.keys(cfg.icons).forEach((k) => f.append(h("div", { class: "grid2" }, [fText("Symbol „" + k + "“", cfg.icons[k], "symbol", { required: true }), fText("Bedeutung", cfg.icons[k], "label", { required: true })])));
  }

  function usedCategories() {
    const u = {};
    cfg.regions.forEach((r) => (r.pins || []).forEach((p) => { u[p.category] = (u[p.category] || 0) + 1; }));
    return u;
  }
  function formCategories(f) {
    f.append(h("h2", { text: "Kategorien" }), h("p", { class: "lead", text: "Pins werden nach Kategorien eingefärbt und lassen sich danach filtern." }));
    const used = usedCategories();
    Object.keys(cfg.categories).forEach((k) => {
      const c = cfg.categories[k];
      const lab = h("input", { type: "text", value: c.label });
      lab.addEventListener("input", () => { c.label = lab.value; touch(true); });
      const col = h("input", { type: "color", value: c.color });
      col.addEventListener("input", () => { c.color = col.value; touch(true); });
      const del = h("button", { class: "ibtn", type: "button", title: used[k] ? used[k] + " Pins verwenden diese Kategorie" : "Kategorie löschen", text: "✕", disabled: !!used[k],
        onclick: () => { delete cfg.categories[k]; touch(true); renderForm(); } });
      f.append(h("div", { class: "rowf cat" }, [lab, col, del]));
    });
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn ghost", type: "button", text: "+ Kategorie", onclick: () => {
      const id = uniqueId("kategorie", Object.keys(cfg.categories));
      cfg.categories[id] = { label: "Neue Kategorie", color: "#7a5195" };
      touch(true); renderForm();
    } })]));
    f.append(h("p", { class: "note", text: "Kategorien, die noch von Pins verwendet werden, lassen sich nicht löschen." }));
  }

  // ---- Kartendaten: eigene Vektordaten (GeoJSON) als Datensatz
  const KINDS = [["border", "Landesgrenze (Fläche)"], ["districts", "Bezirke / Gebiete (Flächen)"], ["lakes", "Seen (Flächen)"], ["rivers", "Flüsse (Linien)"],
    ["places", "Orte (Punkte)"], ["peaks", "Berge (Punkte)"], ["regions", "Landschaftsnamen (Punkte)"], ["labels", "Nachbarnamen (Punkte)"], ["context", "Umgebung, z. B. Nachbarländer (Flächen)"]];
  const KIND_GEOM = { border: "area", districts: "area", lakes: "area", context: "area", rivers: "line", places: "point", peaks: "point", regions: "point", labels: "point" };
  const NAME_KEYS = ["name", "Name", "NAME", "bezeichnung", "Bezeichnung", "BEZEICHNUNG", "label", "Label", "titel", "Titel", "gemeinde", "ort"];

  function geomPoints(g) {
    if (!g) return [];
    if (g.type === "Point") return [g.coordinates];
    if (g.type === "MultiPoint" || g.type === "LineString") return g.coordinates;
    if (g.type === "MultiLineString" || g.type === "Polygon") return [].concat(...g.coordinates);
    if (g.type === "MultiPolygon") return [].concat(...g.coordinates.map((p) => [].concat(...p)));
    return [];
  }
  function ringArea(r) { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; }
  function areaLabelPoint(g) {
    const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    let best = null, bestA = 0;
    polys.forEach((p) => { const a = Math.abs(ringArea(p[0])); if (a > bestA) { bestA = a; best = p[0]; } });
    if (!best) return null;
    let cx = 0, cy = 0, A = 0;
    for (let i = 0; i < best.length - 1; i++) { const cr = best[i][0] * best[i + 1][1] - best[i + 1][0] * best[i][1]; A += cr; cx += (best[i][0] + best[i + 1][0]) * cr; cy += (best[i][1] + best[i + 1][1]) * cr; }
    return A ? [+(cy / (3 * A)).toFixed(5), +(cx / (3 * A)).toFixed(5)] : [best[0][1], best[0][0]];
  }
  const r5 = (c) => (typeof c[0] === "number" ? [+c[0].toFixed(5), +c[1].toFixed(5)] : c.map(r5));

  // GeoJSON einer Ebene in das Atlas-Format bringen
  function convertLayer(gj, kind, map) {
    const want = KIND_GEOM[kind], out = [], skipped = { geom: 0, name: 0 };
    (gj.features || []).forEach((ft) => {
      const g = ft.geometry, pr = ft.properties || {};
      if (!g) { skipped.geom++; return; }
      const t = g.type;
      let geom = null;
      if (want === "point") {
        if (t === "Point") geom = { type: "Point", coordinates: r5(g.coordinates) };
        else if (t === "MultiPoint") geom = { type: "Point", coordinates: r5(g.coordinates[0]) };
        else if (/Polygon/.test(t)) { const lp = areaLabelPoint(g); if (lp) geom = { type: "Point", coordinates: [lp[1], lp[0]] }; }
      } else if (want === "line" && /LineString/.test(t)) geom = { type: t, coordinates: r5(g.coordinates) };
      else if (want === "area" && /Polygon/.test(t)) geom = { type: t, coordinates: r5(g.coordinates) };
      if (!geom) { skipped.geom++; return; }
      const name = map.nameField ? String(pr[map.nameField] == null ? "" : pr[map.nameField]).trim() : "";
      if (!name && !["border", "context"].includes(kind)) skipped.name++;
      const props = { name };
      if (kind === "places") { const rk = Number(map.rankField ? pr[map.rankField] : NaN); props.rank = rk >= 1 && rk <= 4 ? Math.round(rk) : (map.defaultRank || 2); }
      if (kind === "peaks" && map.eleField && isFinite(Number(pr[map.eleField]))) props.ele = Math.round(Number(pr[map.eleField]));
      if (kind === "rivers") { const pts = geomPoints(geom); const mid = pts[Math.floor(pts.length / 2)]; props.rank = map.mainRiver ? 3 : 2; props.lp = [mid[1], mid[0]]; }
      if (kind === "districts" || kind === "lakes") { props.lp = areaLabelPoint(geom); props.city = false; }
      out.push({ type: "Feature", properties: props, geometry: geom });
    });
    if (kind === "districts") {   // Farben: Nachbarn verschieden (gemeinsame Eckpunkte)
      const keys = out.map((ft) => new Set(geomPoints(ft.geometry).map((c) => c[0].toFixed(4) + "," + c[1].toFixed(4))));
      out.forEach((ft, i) => {
        const taken = new Set();
        for (let j = 0; j < i; j++) { let n = 0; for (const k of keys[i]) { if (keys[j].has(k) && ++n > 1) break; } if (n > 1) taken.add(out[j].properties.c); }
        let c = 0; while (taken.has(c)) c++;
        ft.properties.c = c;
      });
    }
    return { features: out, skipped };
  }

  function checkCoords(gj) {
    if (gj.crs && gj.crs.properties && gj.crs.properties.name && !/4326|CRS84/.test(gj.crs.properties.name)) return "Die Datei verwendet das Koordinatensystem „" + gj.crs.properties.name + "“.";
    const bad = (gj.features || []).some((ft) => geomPoints(ft.geometry).some((c) => Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90));
    return bad ? "Die Koordinaten sind keine Längen-/Breitengrade (vermutlich Meter, z. B. Lambert/EPSG:31287)." : "";
  }

  function datasetJs(key, ds) {
    return "/* Kartendaten " + ds.name + " – im Atlas-Editor aus GeoJSON erzeugt. */\nwindow.ATLAS_DATA = window.ATLAS_DATA || {};\nwindow.ATLAS_DATA[" + JSON.stringify(key) + "] = " + JSON.stringify(ds) + ";\n";
  }
  function datasetExtent(ds) {
    const pts = [];
    const prefer = Object.values(ds.layers).filter((l) => l.kind === "border");
    (prefer.length ? prefer : Object.values(ds.layers)).forEach((l) => l.data.features.forEach((ft) => geomPoints(ft.geometry).forEach((c) => pts.push(c))));
    if (!pts.length) return null;
    let s = 90, w = 180, n = -90, e = -180;
    pts.forEach((c) => { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); });
    const px = (e - w) * 0.08, py = (n - s) * 0.08;
    return { focus: [[+s.toFixed(4), +w.toFixed(4)], [+n.toFixed(4), +e.toFixed(4)]], bounds: [[+(s - py).toFixed(4), +(w - px).toFixed(4)], [+(n + py).toFixed(4), +(e + px).toFixed(4)]] };
  }
  async function saveDataset(key, ds) {
    const ext = datasetExtent(ds);
    if (ext) { ds.focus = ext.focus; ds.bounds = ext.bounds; }
    DATA[key] = ds;
    const path = "data/" + key + ".js";
    files[path] = new Blob([datasetJs(key, ds)], { type: "text/javascript" });
    if (objUrls[path]) { URL.revokeObjectURL(objUrls[path]); delete objUrls[path]; }
    await idbPut(path, files[path]);
    touch(true);
  }

  function formDataset(f) {
    const key = sel.k;
    if (!key) {   // neuer Datensatz
      f.append(h("h2", { text: "Kartendaten importieren" }), h("p", { class: "lead", text: "Aus eigenen Vektordaten (z. B. vom Verlag oder aus QGIS) entsteht ein Kartendatensatz wie Niederösterreich: mit Ebenen, stummer Karte und Beschriftungsübungen." }));
      const holder = { name: "" };
      f.append(fText("Name des Gebiets", holder, "name", { required: true, ph: "z. B. Kärnten (Verlag)" }));
      f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn", type: "button", text: "Datensatz anlegen", onclick: async () => {
        if (!holder.name.trim()) return;
        const k = uniqueId(holder.name, Object.keys(DATA));
        await saveDataset(k, { name: holder.name.trim(), attribution: "", layers: {} });
        select({ t: "dataset", k });
      } })]));
      f.append(h("p", { class: "note", text: "Benötigt werden GeoJSON-Dateien in Längen-/Breitengraden (WGS84, EPSG:4326) – eine Datei pro Ebene, z. B. Landesgrenze, Bezirke, Flüsse, Seen, Orte, Berge. Aus QGIS: Rechtsklick auf die Ebene → Exportieren → Objekte speichern als … → Format „GeoJSON“, KBS „EPSG:4326“. Shapefiles bitte auf diese Weise umwandeln." }));
      return;
    }
    const ds = DATA[key], own = !!files["data/" + key + ".js"];
    f.append(h("h2", { text: ds.name || key }), h("p", { class: "lead", text: own ? "Eigener Kartendatensatz (im Editor erzeugt)." : "Mitgelieferter Kartendatensatz. Er kann hier nur angesehen werden." }));
    const layers = Object.entries(ds.layers || {});
    f.append(h("ul", { class: "issues" }, layers.map(([id, l]) => h("li", { text: (l.label || id) + " – " + (KINDS.find((k) => k[0] === l.kind) || [0, l.kind])[1] + ", " + l.data.features.length + " Objekte" }))));
    if (!own) { f.append(h("p", { class: "note", text: "In Kartenblättern der Art „Vektorkarte“ bei „Kartendaten“ auswählbar." })); return; }

    f.append(fText("Name des Gebiets", ds, "name", { required: true, tree: true, onchange: () => saveDataset(key, ds) }));
    f.append(fText("Quellenangabe", ds, "attribution", { ph: "z. B. Kartengrundlage: Verlag XY", onchange: () => saveDataset(key, ds) }));

    f.append(h("h3", { text: "Ebene hinzufügen" }));
    const st = { kind: "districts", label: "", nameField: "", rankField: "", eleField: "", defaultRank: 2, mainRiver: false, gj: null };
    const msg = h("div");
    const fieldsBox = h("div");
    const showFields = () => {
      fieldsBox.innerHTML = "";
      if (!st.gj) return;
      const keys = Array.from(new Set([].concat(...(st.gj.features || []).slice(0, 50).map((ft) => Object.keys(ft.properties || {})))));
      const opts = [["", "– keines –"]].concat(keys.map((k) => [k, k]));
      if (!st.nameField) st.nameField = keys.find((k) => NAME_KEYS.includes(k)) || keys[0] || "";
      fieldsBox.append(fSelect("Feld mit dem Namen", opts, () => st.nameField, (v) => { st.nameField = v; }));
      if (st.kind === "places") {
        fieldsBox.append(fSelect("Feld mit der Bedeutung (1–4, optional)", opts, () => st.rankField, (v) => { st.rankField = v; }, "4 = Hauptstadt, 3 = Landeshauptstadt, 2 = Bezirkshauptort/Stadt, 1 = Ort. Ohne Feld gilt der Standardwert."));
        fieldsBox.append(fSelect("Standard-Bedeutung", [["2", "2 – Stadt / Bezirkshauptort"], ["1", "1 – Ort"], ["3", "3 – Landeshauptstadt"]], () => String(st.defaultRank), (v) => { st.defaultRank = Number(v); }));
      }
      if (st.kind === "peaks") fieldsBox.append(fSelect("Feld mit der Höhe (optional)", opts, () => st.eleField, (v) => { st.eleField = v; }));
      if (st.kind === "rivers") fieldsBox.append(fCheck("Hauptfluss (breiter dargestellt)", () => st.mainRiver, (v) => { st.mainRiver = v; }));
    };
    f.append(fSelect("Art der Ebene", KINDS, () => st.kind, (v) => { st.kind = v; showFields(); }));
    f.append(fText("Bezeichnung (im Ebenen-Menü)", st, "label", { ph: "z. B. Flüsse" }));
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn ghost", type: "button", text: "GeoJSON-Datei wählen …", onclick: () => {
      const inp = h("input", { type: "file", accept: ".geojson,.json,application/geo+json,application/json" });
      inp.onchange = async () => {
        const file = inp.files[0]; if (!file) return;
        msg.innerHTML = "";
        try {
          const gj = JSON.parse(await file.text());
          const fc = gj.type === "FeatureCollection" ? gj : gj.type === "Feature" ? { type: "FeatureCollection", features: [gj] } : null;
          if (!fc) throw new Error("Keine GeoJSON-FeatureCollection.");
          const bad = checkCoords(fc);
          if (bad) { msg.append(h("p", { class: "note warn", text: bad + " Bitte in QGIS als GeoJSON mit KBS „EPSG:4326 – WGS 84“ exportieren." })); return; }
          st.gj = fc; st.file = file.name;
          if (!st.label) st.label = file.name.replace(/\.[^.]+$/, "");
          msg.append(h("p", { class: "note ok", text: file.name + ": " + fc.features.length + " Objekte gelesen. Felder zuordnen und übernehmen." }));
          showFields();
        } catch (e) { msg.append(h("p", { class: "note warn", text: "Die Datei konnte nicht gelesen werden: " + e.message })); }
      };
      inp.click();
    } })]), msg, fieldsBox);
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn", type: "button", text: "Ebene übernehmen", onclick: async () => {
      if (!st.gj) { msg.innerHTML = ""; msg.append(h("p", { class: "note warn", text: "Bitte zuerst eine GeoJSON-Datei wählen." })); return; }
      const res = convertLayer(st.gj, st.kind, st);
      if (!res.features.length) { msg.innerHTML = ""; msg.append(h("p", { class: "note warn", text: "Keine passenden Objekte gefunden – passt die Art der Ebene zur Geometrie (Punkte/Linien/Flächen)?" })); return; }
      const id = uniqueId(st.label || st.kind, Object.keys(ds.layers));
      ds.layers[id] = { kind: st.kind, label: st.label || st.kind, data: { type: "FeatureCollection", features: res.features } };
      await saveDataset(key, ds);
      renderForm();
      const note = res.features.length + " Objekte übernommen" + (res.skipped.geom ? ", " + res.skipped.geom + " mit unpassender Geometrie übersprungen" : "") + (res.skipped.name ? ", " + res.skipped.name + " ohne Namen" : "") + ".";
      $("#form").prepend(h("p", { class: "note ok", text: note }));
    } })]));

    if (layers.length) {
      f.append(h("h3", { text: "Ebenen" }));
      layers.forEach(([id, l]) => {
        const lab = h("input", { type: "text", value: l.label || id });
        lab.addEventListener("change", () => { l.label = lab.value; saveDataset(key, ds); });
        const del = armed(h("button", { class: "ebtn small danger", type: "button", text: "Löschen" }), "Löschen", "Sicher?", () => { delete ds.layers[id]; saveDataset(key, ds); renderForm(); });
        f.append(h("div", { class: "rowf", style: "grid-template-columns:1fr auto auto" }, [lab, h("small", { text: l.data.features.length + " · " + (KINDS.find((k) => k[0] === l.kind) || [0, l.kind])[1].split(" (")[0] }), del]));
      });
    }

    f.append(h("h3", { text: "Hintergrundbild (optional)" }));
    f.append(fCheck("Eigenes Kartenbild als Hintergrund dieser Kartendaten", () => !!ds.background, (v) => {
      if (v) ds.background = { label: "Kartenbild", georef: { points: [] } }; else delete ds.background; saveDataset(key, ds); renderForm();
    }, "Zum Beispiel eine unbeschriftete Relief- oder Verlagskarte. Sie wird über Passpunkte eingepasst."));
    if (ds.background) {
      const bg = ds.background;
      f.append(fImage("Hintergrundbild", bg, "src", { onImage: (w, hgt) => { bg.width = w; bg.height = hgt; saveDataset(key, ds); renderForm(); } }));
      placeSection(f, bg, false);
      f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn small ghost", type: "button", text: "Hintergrund speichern", onclick: () => saveDataset(key, ds) })]));
    }

    f.append(h("h3", { text: "Kartenblätter anlegen" }));
    f.append(h("p", { class: "lead", text: "Legt in einer Region eine Karte, eine politische Karte (falls Bezirke vorhanden) und eine stumme Karte mit Beschriftungsübungen aus diesen Kartendaten an." }));
    const target = { r: "0" };
    f.append(fSelect("Region", cfg.regions.map((r, i) => [String(i), r.name]), () => target.r, (v) => { target.r = v; }));
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn", type: "button", text: "Kartenblätter anlegen", onclick: () => {
      if (!Object.keys(ds.layers).length) return;
      const r = cfg.regions[Number(target.r)], ids = r.sheets.map((x) => x.id);
      const kinds = Object.entries(ds.layers).map(([id, l]) => [id, l.kind]);
      const all = kinds.map((k) => k[0]);
      const has = (kind) => kinds.filter((k) => k[1] === kind).map((k) => k[0]);
      const sets = [];
      ["places", "rivers", "lakes", "peaks", "regions", "districts"].forEach((kind) => has(kind).forEach((id) => sets.push({ label: ds.layers[id].label || kind, layer: id })));
      const base = slug(ds.name);
      const push = (sh) => { sh.id = uniqueId(sh.id, ids); ids.push(sh.id); r.sheets.push(sh); };
      push({ id: base + "-karte", label: ds.name + " – Karte", type: "vector", data: key, layers: all.filter((id) => ds.layers[id].kind !== "districts"), grid: { cols: 8, rows: 6 } });
      if (has("districts").length) push({ id: base + "-politisch", label: ds.name + " – politisch", type: "vector", data: key, background: false, districtFill: true, layers: all, grid: { cols: 8, rows: 6 } });
      push({ id: base + "-stumm", label: ds.name + " – stumm", type: "vector", data: key, blank: true, pins: false, layers: all, hiddenLayers: has("districts"), grid: { cols: 8, rows: 6 }, exercise: { sets } });
      touch(true);
      select({ t: "region", r: Number(target.r) });
    } })]));
    f.append(h("h3", { text: "Datensatz" }));
    f.append(h("div", { class: "actions" }, [armed(h("button", { class: "ebtn danger small", type: "button", text: "Datensatz löschen" }), "Datensatz löschen", "Wirklich löschen?", async () => {
      delete DATA[key]; delete files["data/" + key + ".js"]; await idbDel("data/" + key + ".js"); touch(true); select({ t: "general" });
    })]));
  }

  // ---- Regionen
  // Neue Regionen starten mit einer weltweiten Online-Karte (basemap.at zeigt nur Österreich)
  function newRegion(taken) {
    const p = TILE_PRESETS.osm;
    return { id: uniqueId("region", taken), name: "Neue Region", description: "", pins: [],
      sheets: [{ id: "karte", label: "Karte (online)", type: "tiles", url: p.url, attribution: p.attribution, center: [48.5, 12], zoom: 4, minZoom: 2, maxZoom: 18 }] };
  }
  function addRegion() {
    cfg.regions.push(newRegion(cfg.regions.map((r) => r.id)));
    touch();
    select({ t: "region", r: cfg.regions.length - 1 });
  }
  function formRegion(f) {
    const r = region();
    f.append(h("h2", { text: r.name || "Region" }), h("p", { class: "lead", text: "Eine Region ist z. B. ein Bundesland, ein Land oder ein Thema. Sie enthält Kartenblätter und Pins." }));
    f.append(fText("Name", r, "name", { required: true, tree: true }));
    f.append(fText("Kurzbeschreibung", r, "description", { help: "Erscheint klein unter dem Namen in der Regionsliste." }));
    f.append(fText("Kennung (für Direktlinks)", r, "id", { required: true, help: "Nur Kleinbuchstaben, Ziffern und Bindestriche. Direktlink: index.html#" + r.id,
      onchange: (v) => { r.id = slug(v); } }));
    f.append(h("p", { class: "note", text: r.sheets.length + " Kartenblätter · " + (r.pins || []).length + " Pins. Wähle links ein Kartenblatt oder einen Pin, um ihn zu bearbeiten." }));
    f.append(h("div", { class: "actions" }, [
      ...moveButtons(cfg.regions, sel.r, (j) => { sel.r = j; renderForm(); }),
      armed(h("button", { class: "ebtn danger small", type: "button", text: "Region löschen" }), "Region löschen", "Wirklich löschen?", () => {
        if (cfg.regions.length < 2) return alertNote(f, "Die letzte Region kann nicht gelöscht werden.");
        cfg.regions.splice(sel.r, 1); touch(); select({ t: "general" });
      })
    ]));
  }
  function alertNote(f, txt) { f.prepend(h("p", { class: "note warn", text: txt })); }

  // ---- Kartenblätter
  function addSheet() {
    const r = region();
    r.sheets.push({ id: uniqueId("blatt", r.sheets.map((s) => s.id)), label: "Neues Kartenblatt", type: "image" });
    touch();
    select({ t: "sheet", r: sel.r, s: r.sheets.length - 1 });
  }
  const TYPE_KEYS = {
    vector: ["data", "layers", "hiddenLayers", "background", "backgroundImage", "districtFill", "blank", "exercise", "extraZoomLevels"],
    image: ["src", "width", "height", "metersPerPixel", "extraZoomLevels", "bounds", "georef", "quizTolerance", "attribution", "exercise", "tiles"],
    tiles: ["url", "attribution", "subdomains", "center", "zoom", "minZoom", "maxZoom", "bounds", "fallbackUrl", "fallbackAttribution"],
    picture: ["src", "magnifier"]
  };
  function changeType(s, type) {
    const keep = ["id", "label", "type", "thumb", "grid", "legend", "quiz", "pins"].concat(TYPE_KEYS[type]);
    Object.keys(s).forEach((k) => { if (!keep.includes(k)) delete s[k]; });
    s.type = type;
    if (type === "tiles" && !s.url) { const p = TILE_PRESETS.basemap; Object.assign(s, { url: p.url, attribution: p.attribution, center: [47.7, 13.3], zoom: 7, minZoom: 5, maxZoom: 18 }); }
    if (type === "vector" && !s.data) { s.data = Object.keys(DATA)[0]; }
    if (type === "picture") delete s.grid;
  }
  function formSheet(f) {
    const r = region(), s = sheet();
    f.append(h("h2", { text: s.label || "Kartenblatt" }), h("p", { class: "lead", text: "Region „" + r.name + "“" }));
    f.append(fText("Bezeichnung", s, "label", { required: true, tree: true }));
    f.append(fText("Kennung", s, "id", { required: true, help: "Direktlink: index.html#" + r.id + "/" + s.id, onchange: (v) => { s.id = slug(v); } }));
    f.append(fSelect("Art des Kartenblatts", Object.entries(TYPE_LABELS), () => s.type, (v) => { changeType(s, v); renderForm(); }));

    if (s.type === "vector") sheetVector(f, s);
    if (s.type === "image") sheetImage(f, s);
    if (s.type === "tiles") sheetTiles(f, s);
    if (s.type === "picture") {
      f.append(fImage("Bild", s, "src"));
      f.append(fText("Lupen-Vergrößerung", s, "magnifier", { num: true, step: 0.1, min: 1.2, ph: "2.5" }));
    }
    f.append(h("h3", { text: "Vorschaubild" }));
    f.append(fImage("Vorschaubild (optional)", s, "thumb", { help: "Ohne eigenes Vorschaubild wird das Kartenbild verwendet." }));

    if (s.type !== "picture") {
      f.append(h("h3", { text: "Planquadrate & Pins" }));
      f.append(fCheck("Planquadrate (Raster) anzeigen", () => !!s.grid, (v) => { if (v) s.grid = { cols: 8, rows: 6 }; else delete s.grid; renderForm(); }));
      if (s.grid) f.append(h("div", { class: "grid2" }, [fText("Spalten (A, B, C …)", s.grid, "cols", { num: true, min: 1, required: true }), fText("Zeilen (1, 2, 3 …)", s.grid, "rows", { num: true, min: 1, required: true })]));
      f.append(fCheck("Pins der Region auf diesem Blatt zeigen", () => s.pins !== false, (v) => { if (v) delete s.pins; else s.pins = false; }));
      quizSection(f, s);
      legendSection(f, s);
    }
    f.append(h("h3", { text: "Kartenblatt" }));
    f.append(h("div", { class: "actions" }, [
      ...moveButtons(r.sheets, sel.s, (j) => { sel.s = j; renderForm(); }),
      h("button", { class: "ebtn small ghost", type: "button", text: "Duplizieren", onclick: () => {
        const c = clone(s); c.id = uniqueId(s.id, r.sheets.map((x) => x.id)); c.label = s.label + " (Kopie)";
        r.sheets.splice(sel.s + 1, 0, c); touch(); select({ t: "sheet", r: sel.r, s: sel.s + 1 });
      } }),
      armed(h("button", { class: "ebtn danger small", type: "button", text: "Löschen" }), "Löschen", "Wirklich löschen?", () => {
        if (r.sheets.length < 2) return alertNote(f, "Eine Region braucht mindestens ein Kartenblatt.");
        r.sheets.splice(sel.s, 1); touch(); select({ t: "region", r: sel.r });
      })
    ]));
  }

  function sheetVector(f, s) {
    const keys = Object.keys(DATA);
    if (!keys.length) { f.append(h("p", { class: "note warn", text: "Es sind keine Kartendaten (data/*.js) eingebunden." })); return; }
    f.append(fSelect("Kartendaten", keys.map((k) => [k, DATA[k].name || k]), () => s.data, (v) => { s.data = v; delete s.layers; delete s.hiddenLayers; renderForm(); }));
    const ds = DATA[s.data];
    if (!ds) return;
    f.append(h("h3", { text: "Darstellung" }));
    if (ds.background && !s.backgroundImage) f.append(fCheck("Relief (Höhenschichten) im Hintergrund", () => s.background !== false, (v) => { if (v) delete s.background; else s.background = false; }));
    f.append(fCheck("Eigenes Kartenbild als Hintergrund (z. B. Verlagskarte)", () => !!s.backgroundImage, (v) => {
      if (v) s.backgroundImage = { opacity: 1, georef: { points: [] } }; else delete s.backgroundImage; renderForm();
    }, "Das Bild liegt unter den Ebenen dieser Kartendaten. Über Passpunkte wird es passgenau eingepasst."));
    if (s.backgroundImage) {
      const bg = s.backgroundImage;
      f.append(fImage("Hintergrundbild", bg, "src", { onImage: (w, hgt) => { bg.width = w; bg.height = hgt; renderForm(); } }));
      const op = h("input", { type: "range", min: "0.2", max: "1", step: "0.05", value: String(bg.opacity || 1) });
      op.addEventListener("input", () => { bg.opacity = Number(op.value); touch(); });
      f.append(field("Deckkraft", op));
      placeSection(f, bg, false);
    }
    f.append(fCheck("Stumme Karte – ohne Beschriftungen", () => !!s.blank, (v) => { if (v) s.blank = true; else delete s.blank; }, "Beschriftungen lassen sich im Atlas als Lösung einblenden."));
    if (Object.values(ds.layers).some((l) => l.kind === "districts")) f.append(fCheck("Bezirke farbig füllen (politische Karte)", () => !!s.districtFill, (v) => { if (v) s.districtFill = true; else delete s.districtFill; }));
    f.append(h("h3", { text: "Ebenen" }));
    f.append(h("p", { class: "lead", text: "Links: Ebene verwenden · rechts: beim Öffnen ausgeblendet (im Atlas über „Ebenen“ einblendbar)." }));
    const all = Object.keys(ds.layers);
    const on = () => s.layers || all.slice();
    all.forEach((id) => {
      const use = h("input", { type: "checkbox" }); use.checked = on().includes(id);
      use.addEventListener("change", () => {
        const cur = on().filter((x) => x !== id);
        if (use.checked) cur.splice(all.indexOf(id), 0, id);
        s.layers = all.filter((x) => cur.includes(x));
        touch();
      });
      const hid = h("input", { type: "checkbox" }); hid.checked = (s.hiddenLayers || []).includes(id);
      hid.addEventListener("change", () => {
        const cur = (s.hiddenLayers || []).filter((x) => x !== id);
        if (hid.checked) cur.push(id);
        if (cur.length) s.hiddenLayers = cur; else delete s.hiddenLayers;
        touch();
      });
      f.append(h("div", { class: "rowf", style: "grid-template-columns:auto 1fr auto" }, [use, h("span", { text: ds.layers[id].label || id }), h("label", { class: "check", style: "margin:0;font-size:12.5px;color:var(--ink-2)" }, [hid, "ausgeblendet"])]));
    });

    f.append(h("h3", { text: "Beschriftungsübung (stumme Karte)" }));
    f.append(fCheck("Beschriftungsübung anbieten", () => !!s.exercise, (v) => { if (v) s.exercise = { sets: [{ label: "Städte", layer: all.find((k) => ds.layers[k].kind === "places") || all[0] }] }; else delete s.exercise; renderForm(); }));
    if (s.exercise) {
      const srcOpts = all.filter((k) => !["context", "border", "labels"].includes(ds.layers[k].kind)).map((k) => [k, ds.layers[k].label || k]).concat([["__pins", "Pins dieser Region"]]);
      s.exercise.sets.forEach((set, i) => {
        const lab = h("input", { type: "text", value: set.label || "" });
        lab.addEventListener("input", () => { set.label = lab.value; touch(); });
        const src = fSelect(null, srcOpts, () => set.source === "pins" ? "__pins" : set.layer, (v) => {
          if (v === "__pins") { set.source = "pins"; delete set.layer; } else { delete set.source; set.layer = v; }
          renderForm();
        });
        const isPlaces = set.layer && ds.layers[set.layer] && ds.layers[set.layer].kind === "places";
        const rank = isPlaces ? fSelect(null, RANKS, () => set.minRank || "", (v) => setOpt(set, "minRank", v ? Number(v) : "")) : h("span");
        const del = h("button", { class: "ibtn", type: "button", text: "✕", title: "Übung entfernen", onclick: () => { s.exercise.sets.splice(i, 1); touch(); renderForm(); } });
        f.append(h("div", { class: "rowf r4", style: "grid-template-columns:1fr 1fr 1fr auto" }, [lab, src, rank, del]));
      });
      f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn small ghost", type: "button", text: "+ Übung", onclick: () => { s.exercise.sets.push({ label: "Neue Übung", layer: srcOpts[0][0] }); touch(); renderForm(); } })]));
      f.append(fText("Toleranz beim Ablegen (km, optional)", s.exercise, "toleranceKm", { num: true, step: 0.5, min: 0.5, help: "Standard: Städte und Berge 6 km, Flüsse 4 km, Landschaften 22 km, Bezirke = innerhalb der Fläche." }));
    }
  }

  function sheetImage(f, s) {
    f.append(fImage("Kartenbild", s, "src", { onImage: (w, hgt) => { s.width = w; s.height = hgt; delete s.tiles; renderForm(); }, help: "PNG, JPG oder SVG. Breite und Höhe werden beim Hochladen automatisch übernommen." }));
    f.append(h("div", { class: "grid2" }, [fText("Breite (px)", s, "width", { num: true, min: 1 }), fText("Höhe (px)", s, "height", { num: true, min: 1 })]));
    f.append(h("div", { class: "grid2" }, [
      fText("Meter pro Pixel", s, "metersPerPixel", { num: true, step: "any", help: "Für Strecken- und Flächenmessung." }),
      fText("Zusätzliche Zoomstufen", s, "extraZoomLevels", { num: true, min: 0, ph: "3" })]));
    placeSection(f, s, true);
    if (isPixelSheet(s)) f.append(fText("Quiz-Toleranz (px, optional)", s, "quizTolerance", { num: true, min: 1 }));
    if (isPixelSheet(s)) tileSection(f, s);

    f.append(h("h3", { text: "Stumme Karte: Beschriftungsübung" }));
    f.append(h("p", { class: "lead", text: "Für ein unbeschriftetes Kartenbild: Die Namen der Pins werden an die richtige Stelle gezogen. Tipp: Unten „Pins der Region auf diesem Blatt zeigen“ ausschalten – die Pins bleiben dann unsichtbar, zählen aber für Übung und Quiz." }));
    f.append(fCheck("Beschriftungsübung mit den Pins dieser Region", () => !!s.exercise, (v) => { if (v) s.exercise = { sets: [{ label: "Orte", source: "pins" }] }; else delete s.exercise; renderForm(); }));
    if (s.exercise) {
      const set = s.exercise.sets[0];
      const lab = h("input", { type: "text", value: set.label || "" });
      lab.addEventListener("input", () => { set.label = lab.value; touch(); });
      f.append(field("Name der Übung", lab));
    }
  }
  // ---- Große Kartenbilder in Kacheln zerlegen (nur Bilder ohne Passpunkte/Bildränder)
  const TILE = 512;
  function tileLevels(w, hgt) { return Math.max(0, Math.ceil(Math.log2(Math.max(w, hgt) / TILE))); }
  // Alle Dateien einer Kachel-Pyramide (gleiche Regeln wie im Atlas und in tools/make_tiles.py)
  function tilePaths(s) {
    const t = s.tiles, out = [t.path + "/preview.jpg"], TS = t.size || TILE;
    for (let k = 0; k <= t.levels; k++) {
      const sc = Math.pow(2, k - t.levels), w = Math.ceil(s.width * sc), hgt = Math.ceil(s.height * sc);
      for (let x = 0; x * TS < w; x++) for (let y = 0; y * TS < hgt; y++) {
        const edge = (x + 1) * TS > w || (y + 1) * TS > hgt;
        out.push(t.path + "/" + k + "/" + x + "/" + y + "." + (edge ? "png" : t.ext || "jpg"));
      }
    }
    return out;
  }
  async function dropFiles(prefix) {
    for (const p of Object.keys(files)) if (p.startsWith(prefix)) {
      delete files[p];
      if (objUrls[p]) { URL.revokeObjectURL(objUrls[p]); delete objUrls[p]; }
      await idbDel(p);
    }
  }
  async function makeTiles(s, progress) {
    const blob = files[s.src];
    if (!blob) throw new Error("Das Kartenbild muss hier im Editor hochgeladen worden sein.");
    const bmp = await createImageBitmap(blob);
    const W = bmp.width, H = bmp.height, K = tileLevels(W, H);
    const reg = cfg.regions[sel.r] || {};
    const base = "assets/uploads/tiles/" + slug((reg.id ? reg.id + "-" : "") + (s.id || "karte"));
    await dropFiles(base + "/");
    let total = 0;
    for (let k = 0; k <= K; k++) total += Math.ceil(Math.ceil(W / Math.pow(2, K - k)) / TILE) * Math.ceil(Math.ceil(H / Math.pow(2, K - k)) / TILE);
    const enc = (cv, type) => new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Kachel konnte nicht erzeugt werden."))), type, 0.86));
    const put = async (path, b) => { files[path] = b; await idbPut(path, b); };
    let prev = bmp, done = 0, preview = null;
    for (let k = K; k >= 0; k--) {
      const sc = Math.pow(2, k - K), w = Math.ceil(W * sc), hgt = Math.ceil(H * sc);
      let src = prev;
      if (k < K) {   // jede Stufe halb so groß wie die vorige: gute Qualität bei wenig Speicher
        const cv = document.createElement("canvas"); cv.width = w; cv.height = hgt;
        const cx = cv.getContext("2d"); cx.imageSmoothingQuality = "high";
        cx.drawImage(prev, 0, 0, w, hgt);
        src = cv;
      }
      if (!preview && Math.max(w, hgt) <= 2048) preview = src;
      for (let x = 0; x * TILE < w; x++) for (let y = 0; y * TILE < hgt; y++) {
        const tw = Math.min(TILE, w - x * TILE), th = Math.min(TILE, hgt - y * TILE), edge = tw < TILE || th < TILE;
        const tc = document.createElement("canvas"); tc.width = TILE; tc.height = TILE;
        const tx = tc.getContext("2d");
        if (!edge) { tx.fillStyle = "#fff"; tx.fillRect(0, 0, TILE, TILE); }
        tx.drawImage(src, x * TILE, y * TILE, tw, th, 0, 0, tw, th);
        await put(base + "/" + k + "/" + x + "/" + y + "." + (edge ? "png" : "jpg"), await enc(tc, edge ? "image/png" : "image/jpeg"));
        done++;
        if (done % 8 === 0) { progress(done, total); await new Promise((r) => setTimeout(r)); }
      }
      if (prev !== bmp && prev !== preview) { prev.width = prev.height = 0; }
      prev = src;
    }
    const pc = document.createElement("canvas"); pc.width = preview.width; pc.height = preview.height;
    const px = pc.getContext("2d"); px.fillStyle = "#fff"; px.fillRect(0, 0, pc.width, pc.height); px.drawImage(preview, 0, 0);
    await put(base + "/preview.jpg", await enc(pc, "image/jpeg"));
    bmp.close();
    s.tiles = { path: base, levels: K, size: TILE, original: s.src };
    s.width = W; s.height = H; s.src = base + "/preview.jpg";
    progress(total, total);
  }
  function tileSection(f, s) {
    f.append(h("h3", { text: "Große Kartenbilder: Kacheln" }));
    if (s.tiles) {
      f.append(h("p", { class: "note ok", text: "Dieses Kartenbild ist in Kacheln zerlegt (" + (s.tiles.levels + 1) + " Zoomstufen, " + (tilePaths(s).length - 1) + " Kacheln). Der Atlas lädt nur die Ausschnitte, die gerade zu sehen sind; „Kartenbild“ oben ist ein kleines Vorschaubild." }));
      f.append(h("div", { class: "actions" }, [armed(h("button", { class: "ebtn small ghost", type: "button", text: "Kacheln entfernen" }), "Kacheln entfernen", "Wirklich entfernen?", async () => {
        const orig = s.tiles.original, path = s.tiles.path;
        delete s.tiles;
        if (orig && files[orig]) s.src = orig;
        await dropFiles(path + "/");
        touch(true); renderForm();
      })]));
      return;
    }
    const big = Math.max(s.width || 0, s.height || 0);
    f.append(h("p", { class: "lead", text: "Sehr große Kartenbilder (ab etwa 4000 Pixel Kantenlänge) laden schneller und bleiben beim Zoomen scharf, wenn sie in Kacheln von 512 × 512 Pixel zerlegt werden – wie bei Online-Karten. Das geschieht hier im Browser." + (big ? " Dieses Bild: " + s.width + " × " + s.height + " Pixel." : "") }));
    if (!s.src || !files[s.src]) {
      f.append(h("p", { class: "note", text: "Möglich für Kartenbilder, die hier hochgeladen wurden. Für Bilder über ca. 15 000 Pixel gibt es das Programm tools/make_tiles.py (siehe Anleitung)." }));
      return;
    }
    if (big <= 2048) { f.append(h("p", { class: "note", text: "Für dieses Bild nicht nötig – es ist klein genug." })); return; }
    const prog = h("p", { class: "note", hidden: true });
    const btn = h("button", { class: "ebtn", type: "button", text: "In Kacheln zerlegen", onclick: async () => {
      btn.disabled = true; prog.hidden = false; prog.className = "note"; prog.textContent = "Kacheln werden erzeugt …";
      try {
        await makeTiles(s, (d, t) => { prog.textContent = "Kacheln werden erzeugt … " + d + " von " + t; });
        touch(true); renderForm();
      } catch (e) {
        prog.className = "note warn"; prog.textContent = "Das hat nicht geklappt: " + e.message + " Bei sehr großen Bildern reicht der Speicher des Browsers manchmal nicht – dann tools/make_tiles.py verwenden.";
        btn.disabled = false;
      }
    } });
    f.append(h("div", { class: "actions" }, [btn]), prog);
  }

  // ---- Lage eines eigenen Bildes: ohne (Pixel) / Passpunkte / Bildränder
  function knownPlaces() {
    const out = [];
    Object.keys(DATA).forEach((k) => {
      const ds = DATA[k];
      Object.values(ds.layers || {}).forEach((l) => {
        if (!["places", "peaks"].includes(l.kind)) return;
        l.data.features.forEach((ft) => {
          if (ft.geometry.type !== "Point" || !ft.properties.name) return;
          out.push({ label: ft.properties.name + " (" + (ds.name || k) + ")", name: ft.properties.name, lat: ft.geometry.coordinates[1], lng: ft.geometry.coordinates[0] });
        });
      });
    });
    cfg.regions.forEach((r) => (r.pins || []).forEach((p) => { if (typeof p.lat === "number") out.push({ label: p.name + " (Pin, " + r.name + ")", name: p.name, lat: p.lat, lng: p.lng }); }));
    return out;
  }
  function placeSection(f, o, isSheet) {
    f.append(h("h3", { text: "Lage auf der Karte" }));
    const mode = o.georef ? "georef" : o.bounds ? "bounds" : "pixel";
    const opts = (isSheet ? [["pixel", "Ohne – Positionen in Pixeln (x/y)"]] : []).concat([["georef", "Passpunkte – passgenau einpassen (empfohlen)"], ["bounds", "Bildränder – nur für Bilder in Web-Mercator"]]);
    f.append(fSelect("Wie liegt das Bild auf der Erde?", opts, () => mode, (v) => {
      delete o.georef; delete o.bounds;
      if (v === "georef") o.georef = { points: [] };
      if (v === "bounds") o.bounds = [[47, 9.5], [49, 17]];
      renderForm();
    }, isSheet ? "Mit Passpunkten oder Bildrändern gelten für Pins Breite/Länge – dieselben Pins wie auf den anderen Karten der Region; Messen und Quiz rechnen in km." : null));
    if (o.bounds) { boundsFields(f, o, "Bildränder (Süd, West, Nord, Ost)"); return; }
    if (!o.georef) return;
    f.append(h("p", { class: "lead", text: "Wähle mindestens 3, besser 5–8 Orte, die weit über die Karte verteilt sind (auch in den Ecken). Für jeden Ort: Name aus der Liste wählen (oder Breite/Länge eintragen) und mit „Im Bild“ die Stelle im Kartenbild anklicken." }));
    const places = knownPlaces();
    const dl = h("datalist", { id: "known-places" }, places.map((pl) => h("option", { value: pl.label })));
    f.append(dl);
    const pts = o.georef.points;
    const table = h("div", { class: "gcp" });
    const quality = h("div", { class: "note" });
    function updateQuality() {
      const fit = window.AtlasGeoref ? window.AtlasGeoref.fit(pts) : null;
      const usable = window.AtlasGeoref ? window.AtlasGeoref.usable(pts) : [];
      table.querySelectorAll(".gcp-res").forEach((el, i) => {
        const k = usable.indexOf(pts[i]);
        el.textContent = "Abweichung: " + (fit && k >= 0 ? fit.residualsKm[k].toLocaleString("de-AT", { maximumFractionDigits: 2 }) + " km" : "– (Punkt unvollständig oder noch zu wenige Punkte)");
      });
      if (!fit) {
        quality.className = "note warn";
        quality.textContent = usable.length + " vollständige Passpunkte – mindestens 3 nötig (nicht alle auf einer Linie). Bis dahin wird das Bild ohne Lage angezeigt.";
        return;
      }
      const good = fit.rmsKm < 0.5, ok = fit.rmsKm < 2;
      quality.className = "note " + (good ? "ok" : ok ? "" : "warn");
      quality.textContent = fit.count + " Passpunkte · mittlere Abweichung " + fit.rmsKm.toLocaleString("de-AT", { maximumFractionDigits: 2 }) + " km, größte " + fit.maxKm.toLocaleString("de-AT", { maximumFractionDigits: 2 }) + " km – " +
        (good ? "sehr gut." : ok ? "brauchbar. Mehr Punkte an den Rändern verbessern das Ergebnis." : "zu ungenau. Prüfe den Punkt mit der größten Abweichung (falscher Ort oder falsch angeklickt?).");
    }
    function row(pt, i) {
      const name = h("input", { type: "text", value: pt.name || "", list: "known-places", placeholder: "Ort, z. B. Linz" });
      name.addEventListener("change", () => {
        const hit = places.find((pl) => pl.label === name.value) || places.find((pl) => pl.name === name.value);
        if (hit) { pt.name = hit.name; pt.lat = hit.lat; pt.lng = hit.lng; name.value = hit.name; lat.value = hit.lat; lng.value = hit.lng; }
        else pt.name = name.value;
        touch(); updateQuality();
      });
      const num = (key, ph) => { const inp = h("input", { type: "number", step: "any", placeholder: ph }); inp.value = pt[key] === undefined ? "" : pt[key]; inp.addEventListener("input", () => { setOpt(pt, key, inp.value === "" ? "" : Number(inp.value)); touch(); updateQuality(); }); return inp; };
      const lat = num("lat", "Breite"), lng = num("lng", "Länge");
      const xy = h("span", { class: "gcp-xy", text: typeof pt.x === "number" ? pt.x + " / " + pt.y : "noch nicht gesetzt" });
      const pick = h("button", { class: "ebtn small", type: "button", text: "Im Bild", onclick: () => {
        if (!o.src || !o.width) { quality.className = "note warn"; quality.textContent = "Bitte zuerst das Kartenbild hochladen."; return; }
        openImagePicker(o, i, (x, y) => { pt.x = x; pt.y = y; xy.textContent = x + " / " + y; touch(); updateQuality(); });
      } });
      const del = h("button", { class: "ibtn", type: "button", text: "✕", title: "Passpunkt entfernen", onclick: () => { pts.splice(i, 1); touch(); renderForm(); } });
      return h("div", { class: "gcp-row" }, [name, lat, lng, h("div", { class: "gcp-pick" }, [pick, xy]), h("span", { class: "gcp-res", text: "–" }), del]);
    }
    table.append(h("div", { class: "gcp-row gcp-head" }, ["Ort", "Breite", "Länge", "Stelle im Bild (x / y)", "Abweichung", ""].map((t) => h("span", { text: t }))));
    pts.forEach((pt, i) => table.append(row(pt, i)));
    f.append(table);
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn small ghost", type: "button", text: "+ Passpunkt", onclick: () => { pts.push({}); touch(); renderForm(); } })]));
    f.append(quality);
    updateQuality();
  }

  // Fenster zum Anklicken einer Stelle im eigenen Kartenbild (mit Zoom)
  function openImagePicker(o, idx, done) {
    const pts = o.georef.points, pt = pts[idx];
    const box = h("div", { class: "picker", role: "dialog", "aria-label": "Passpunkt im Bild setzen" });
    const mapEl = h("div", { class: "picker-map" });
    const close = () => { map.remove(); box.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    box.append(h("div", { class: "picker-head" }, [
      h("strong", { text: "Klicke im Bild auf „" + (pt.name || "Passpunkt " + (idx + 1)) + "“" }),
      h("span", { text: "Mausrad zoomt · Esc bricht ab" }),
      h("button", { class: "ebtn small ghost", type: "button", text: "Abbrechen", onclick: close })]), mapEl);
    document.body.append(box);
    document.addEventListener("keydown", onKey);
    const map = L.map(mapEl, { crs: L.CRS.Simple, zoomSnap: 0.25, minZoom: -6, attributionControl: false });
    const b = L.latLngBounds([-o.height, 0], [0, o.width]);   // lat = -y, lng = x
    L.imageOverlay(resolve(o.src), b).addTo(map);
    map.fitBounds(b);
    map.setMaxZoom(map.getZoom() + 5);
    pts.forEach((q, j) => {
      if (typeof q.x !== "number") return;
      L.circleMarker([-q.y, q.x], { radius: 6, color: "#fff", weight: 2, fillColor: j === idx ? "#c0272d" : "#1f5f99", fillOpacity: 1 })
        .bindTooltip(q.name || "Punkt " + (j + 1), { permanent: true, direction: "right" }).addTo(map);
    });
    map.getContainer().style.cursor = "crosshair";
    map.on("click", (e) => { done(Math.round(e.latlng.lng), Math.round(-e.latlng.lat)); close(); });
  }

  function boundsFields(f, s, label) {
    const b = s.bounds;
    const num = (i, j, ph) => { const inp = h("input", { type: "number", step: "any", placeholder: ph }); inp.value = b[i][j]; inp.addEventListener("input", () => { b[i][j] = Number(inp.value); touch(); }); return inp; };
    f.append(field(label, h("div", { class: "grid4" }, [num(0, 0, "Süd"), num(0, 1, "West"), num(1, 0, "Nord"), num(1, 1, "Ost")])));
  }

  function sheetTiles(f, s) {
    const presetKey = Object.keys(TILE_PRESETS).find((k) => TILE_PRESETS[k].url === s.url) || "";
    f.append(fSelect("Kartendienst", [["", "eigene Adresse"]].concat(Object.entries(TILE_PRESETS).map(([k, p]) => [k, p.label])), () => presetKey, (v) => {
      if (!v) return; const p = TILE_PRESETS[v]; s.url = p.url; s.attribution = p.attribution; s.maxZoom = Math.min(s.maxZoom || p.maxZoom, p.maxZoom); renderForm();
    }));
    f.append(fText("Kachel-Adresse", s, "url", { required: true, help: "{z}, {x}, {y} werden ersetzt. Nur Dienste verwenden, deren Nutzungsbedingungen das erlauben." }));
    f.append(fText("Quellenangabe (HTML erlaubt)", s, "attribution"));
    s.center = s.center || [47.7, 13.3];
    const c = s.center;
    const cl = (i, ph) => { const inp = h("input", { type: "number", step: "any", placeholder: ph }); inp.value = c[i]; inp.addEventListener("input", () => { c[i] = Number(inp.value); touch(); }); return inp; };
    f.append(field("Startpunkt (Breite, Länge)", h("div", { class: "grid2" }, [cl(0, "Breite"), cl(1, "Länge")])));
    f.append(h("div", { class: "grid3" }, [fText("Start-Zoom", s, "zoom", { num: true, required: true }), fText("Min. Zoom", s, "minZoom", { num: true }), fText("Max. Zoom", s, "maxZoom", { num: true })]));
    f.append(fCheck("Kartenausschnitt begrenzen", () => !!s.bounds, (v) => { if (v) s.bounds = [[c[0] - 1, c[1] - 1.5], [c[0] + 1, c[1] + 1.5]]; else delete s.bounds; renderForm(); }));
    if (s.bounds) boundsFields(f, s, "Grenzen (Süd, West, Nord, Ost)");
    const state = h("span", { class: "pickstate" });
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn ghost", type: "button", text: "Aktuellen Vorschau-Ausschnitt übernehmen", onclick: () => {
      gotoPreview(region().id, s.id);
      state.textContent = "Lese Ausschnitt …";
      viewCb = (m) => {
        s.center = [round5(m.center[0]), round5(m.center[1])]; s.zoom = m.zoom;
        if (s.bounds) s.bounds = m.bounds.map((p) => [round5(p[0]), round5(p[1])]);
        touch(); renderForm();
      };
      setTimeout(() => frame.contentWindow.postMessage({ type: "atlas:getView" }, "*"), 300);
    } }), state]));
  }
  const round5 = (v) => Math.round(v * 1e5) / 1e5;

  function quizSection(f, s) {
    f.append(h("h3", { text: "Quiz „Orte finden“" }));
    const q = () => (s.quiz = s.quiz || {});
    const tidy = () => { if (s.quiz && !Object.keys(s.quiz).length) delete s.quiz; };
    f.append(fCheck("Pins als Quiz-Orte verwenden", () => !(s.quiz && s.quiz.pins === false), (v) => { if (v) delete q().pins; else q().pins = false; tidy(); }));
    const ds = s.type === "vector" && DATA[s.data];
    if (ds) {
      const pointLayers = Object.keys(ds.layers).filter((k) => ["places", "peaks", "regions"].includes(ds.layers[k].kind));
      const box = h("div", { class: "checks" });
      pointLayers.forEach((k) => box.append(fCheck(ds.layers[k].label || k, () => s.quiz && (s.quiz.layers || []).includes(k), (v) => {
        const cur = ((s.quiz && s.quiz.layers) || []).filter((x) => x !== k);
        if (v) cur.push(k);
        if (cur.length) q().layers = cur; else if (s.quiz) delete s.quiz.layers;
        tidy();
      })));
      f.append(field("Zusätzlich Kartenobjekte abfragen", box));
      f.append(fSelect("Städte im Quiz", RANKS, () => (s.quiz && s.quiz.minRank) || "", (v) => { if (v) q().minRank = Number(v); else if (s.quiz) delete s.quiz.minRank; tidy(); }));
    }
    const qq = s.quiz || {};
    const holder = { count: qq.count, prompt: qq.prompt, toleranceKm: qq.toleranceKm };
    const sync = () => { ["count", "prompt", "toleranceKm"].forEach((k) => { if (holder[k] === undefined) { if (s.quiz) delete s.quiz[k]; } else q()[k] = holder[k]; }); tidy(); };
    f.append(h("div", { class: "grid2" }, [fText("Fragen pro Runde", holder, "count", { num: true, min: 1, ph: String((cfg.quiz && cfg.quiz.count) || 8), onchange: sync }),
      fText("Toleranz (km)", holder, "toleranceKm", { num: true, step: 0.5, ph: String((cfg.quiz && cfg.quiz.toleranceKm) || 8), onchange: sync })]));
    f.append(fText("Eigener Fragetext", holder, "prompt", { ph: (cfg.quiz && cfg.quiz.prompt) || "Wo liegt {name}?", onchange: sync, help: "Leer lassen für den Standardtext aus „Allgemein“." }));
  }

  const LEGEND_TYPES = [["area", "Fläche"], ["line", "Linie"], ["border", "Grenze"], ["capital", "Hauptstadt"], ["town", "Stadt"], ["dot", "Ort"], ["peak", "Berg"], ["road", "Straße"], ["rail", "Bahn"], ["note", "Hinweistext"]];
  function legendSection(f, s) {
    f.append(h("h3", { text: "Legende" }));
    if (s.type === "vector") f.append(h("p", { class: "lead", text: "Leer lassen: Die Legende wird aus den Ebenen erzeugt." }));
    (s.legend || []).forEach((it, i) => {
      const type = fSelect(null, LEGEND_TYPES, () => it.type, (v) => { it.type = v; renderForm(); });
      const col = h("input", { type: "color", value: it.color || "#3f7fb3", disabled: !["area", "line"].includes(it.type) });
      col.addEventListener("input", () => { it.color = col.value; touch(); });
      const lab = h("input", { type: "text", value: it.label || "", placeholder: "Beschriftung" });
      lab.addEventListener("input", () => { it.label = lab.value; touch(); });
      const del = h("button", { class: "ibtn", type: "button", text: "✕", onclick: () => { s.legend.splice(i, 1); if (!s.legend.length) delete s.legend; touch(); renderForm(); } });
      f.append(h("div", { class: "rowf r4" }, [type, col, lab, del]));
    });
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn small ghost", type: "button", text: "+ Legendeneintrag", onclick: () => { (s.legend = s.legend || []).push({ type: "area", color: "#9cc9ea", label: "" }); touch(); renderForm(); } })]));
  }

  // ---- Pins
  function addPin() {
    const r = region();
    r.pins = r.pins || [];
    r.pins.push({ category: Object.keys(cfg.categories)[0] || "", icon: "info", name: "Neuer Ort", title: "", text: "" });
    touch();
    select({ t: "pin", r: sel.r, p: r.pins.length - 1 });
    startPick();
  }
  let pickState = null;
  function startPick() {
    if (!frameReady) return;
    syncPreview();
    if (pickState) pickState.textContent = "Klicke jetzt in der Vorschau auf die Karte … (Esc in der Vorschau bricht ab)";
    const target = { r: sel.r, p: sel.p };
    pickCb = (m) => {
      if (m.cancelled || m.error) { if (pickState) pickState.textContent = m.error || "Abgebrochen."; return; }
      const p = cfg.regions[target.r].pins[target.p];
      if ("x" in m.coords) { p.x = m.coords.x; p.y = m.coords.y; } else { p.lat = m.coords.lat; p.lng = m.coords.lng; }
      touch(true);
      if (sel.t === "pin" && sel.r === target.r && sel.p === target.p) renderForm();
    };
    setTimeout(() => frame.contentWindow.postMessage({ type: "atlas:pick" }, "*"), 350);
  }
  function formPin(f) {
    const r = region(), p = pin();
    f.append(h("h2", { text: p.name || "Pin" }), h("p", { class: "lead", text: "Region „" + r.name + "“" }));
    f.append(fText("Ortsname", p, "name", { required: true, tree: true, help: "Wird im Quiz abgefragt („Wo liegt …?“)." }));
    f.append(h("div", { class: "grid2" }, [
      fSelect("Kategorie", Object.keys(cfg.categories).map((k) => [k, cfg.categories[k].label]), () => p.category, (v) => { p.category = v; }),
      fSelect("Symbol", Object.keys(cfg.icons || DEFAULT_ICONS).map((k) => [k, (cfg.icons || DEFAULT_ICONS)[k].symbol + " – " + (cfg.icons || DEFAULT_ICONS)[k].label]), () => p.icon, (v) => { p.icon = v; })
    ]));
    f.append(h("h3", { text: "Position" }));
    pickState = h("span", { class: "pickstate" });
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn", type: "button", text: "Auf der Karte setzen", onclick: startPick }), pickState]));
    f.append(h("div", { class: "grid2 coord" }, [fText("Breite (lat)", p, "lat", { num: true, step: "any", tree: true }), fText("Länge (lng)", p, "lng", { num: true, step: "any", tree: true })]));
    f.append(h("div", { class: "grid2 coord" }, [fText("x (px, eigene Bildkarte)", p, "x", { num: true, tree: true }), fText("y (px)", p, "y", { num: true, tree: true })]));
    f.append(h("p", { class: "note", text: "lat/lng gilt für Vektor-, Online- und georeferenzierte Karten, x/y für eigene Bildkarten. Der Knopf setzt automatisch die passenden Werte für das Blatt in der Vorschau." }));
    f.append(h("h3", { text: "Inhalt des Popups" }));
    f.append(fText("Überschrift", p, "title"));
    f.append(fText("Text", p, "text", { area: true }));
    f.append(fImage("Bild", p, "image"));
    f.append(fText("Bildnachweis", p, "credit", { ph: "Foto: …" }));
    f.append(h("h3", { text: "Aufgabe" }));
    const task = { question: p.task && p.task.question, answer: p.task && p.task.answer };
    const syncTask = () => { if (task.question || task.answer) p.task = { question: task.question || "", answer: task.answer || "" }; else delete p.task; };
    f.append(fText("Frage", task, "question", { area: true, onchange: syncTask }));
    f.append(fText("Lösung", task, "answer", { area: true, onchange: syncTask }));
    f.append(h("h3", { text: "Quiz" }));
    f.append(fCheck("Diesen Ort im Quiz abfragen", () => p.quiz !== false, (v) => { if (v) delete p.quiz; else p.quiz = false; }));
    f.append(fText("Eigene Quizfrage", p, "quizQuestion", { ph: "Wo liegt {name}?", help: "Optional. {name} = Ortsname." }));
    f.append(h("h3", { text: "Verknüpfung & Sichtbarkeit" }));
    const sheetOpts = [["", "keine"]].concat(r.sheets.map((s) => [s.id, s.label]));
    f.append(h("div", { class: "grid2" }, [
      fSelect("Knopf öffnet Kartenblatt", sheetOpts, () => p.link && p.link.sheet || "", (v) => { if (v) p.link = Object.assign(p.link || {}, { sheet: v, label: (p.link && p.link.label) || "Zur Karte" }); else delete p.link; renderForm(); }),
      p.link ? fText("Beschriftung des Knopfs", p.link, "label", { required: true }) : h("span")
    ]));
    const box = h("div", { class: "checks" });
    r.sheets.filter((s) => s.type !== "picture").forEach((s) => box.append(fCheck(s.label, () => (p.sheets || []).includes(s.id), (v) => {
      const cur = (p.sheets || []).filter((x) => x !== s.id);
      if (v) cur.push(s.id);
      if (cur.length) p.sheets = cur; else delete p.sheets;
    })));
    f.append(field("Nur auf diesen Kartenblättern zeigen (nichts angehakt = überall)", box));
    f.append(h("h3", { text: "Pin" }));
    f.append(h("div", { class: "actions" }, [
      ...moveButtons(r.pins, sel.p, (j) => { sel.p = j; renderForm(); }),
      h("button", { class: "ebtn small ghost", type: "button", text: "Duplizieren", onclick: () => { const c = clone(p); c.name += " (Kopie)"; r.pins.splice(sel.p + 1, 0, c); touch(); select({ t: "pin", r: sel.r, p: sel.p + 1 }); } }),
      armed(h("button", { class: "ebtn danger small", type: "button", text: "Löschen" }), "Löschen", "Wirklich löschen?", () => { r.pins.splice(sel.p, 1); touch(); select({ t: "region", r: sel.r }); })
    ]));
  }

  // ------------------------------------------------------------------ Prüfen & Exportieren
  function validate() {
    const out = [];
    const ids = {};
    cfg.regions.forEach((r) => {
      if (ids[r.id]) out.push("Kennung „" + r.id + "“ ist doppelt vergeben."); ids[r.id] = 1;
      if (!r.sheets.length) out.push(r.name + ": keine Kartenblätter.");
      const sids = {};
      r.sheets.forEach((s) => {
        if (sids[s.id]) out.push(r.name + ": Blatt-Kennung „" + s.id + "“ ist doppelt."); sids[s.id] = 1;
        if ((s.type === "image" || s.type === "picture") && !s.src) out.push(r.name + " › " + s.label + ": kein Bild.");
        if (s.type === "image" && !s.bounds && !(s.width && s.height)) out.push(r.name + " › " + s.label + ": Breite/Höhe fehlen.");
        if (s.type === "tiles" && (!s.url || !s.center)) out.push(r.name + " › " + s.label + ": Kachel-Adresse oder Startpunkt fehlt.");
        if (s.type === "vector" && !DATA[s.data]) out.push(r.name + " › " + s.label + ": Kartendaten „" + s.data + "“ nicht gefunden.");
      });
      (r.pins || []).forEach((p) => {
        if (!cfg.categories[p.category]) out.push(r.name + " › Pin „" + p.name + "“: Kategorie fehlt.");
        if (typeof p.lat !== "number" && typeof p.x !== "number") out.push(r.name + " › Pin „" + p.name + "“: keine Position.");
        if (p.image && /^assets\/uploads\//.test(p.image) && !files[p.image]) out.push(r.name + " › Pin „" + p.name + "“: hochgeladenes Bild fehlt im Browser.");
      });
    });
    return out;
  }

  function configJs() {
    return "/*\n * KONFIGURATION – Interaktiver Atlas\n * Erstellt mit dem Atlas-Editor am " + new Date().toLocaleString("de-AT") +
      ".\n * Bearbeiten: editor.html öffnen (oder diese Datei direkt ändern).\n */\nwindow.ATLAS_CONFIG = " + JSON.stringify(cfg, null, 2) + ";\n";
  }

  function assetPaths() {
    const set = new Set();
    const add = (p) => { if (p && !/^(https?:|data:|blob:)/.test(p)) set.add(p); };
    cfg.regions.forEach((r) => {
      r.sheets.forEach((s) => { add(s.src); add(s.thumb); if (s.tiles && s.width && s.height) tilePaths(s).forEach(add); if (s.backgroundImage) add(s.backgroundImage.src); if (s.type === "vector" && DATA[s.data] && DATA[s.data].background) add(DATA[s.data].background.src); });
      (r.pins || []).forEach((p) => add(p.image));
    });
    return Array.from(set);
  }
  const CORE = ["index.html", "editor.html", "anleitung.html", "README.md",
    "assets/anleitung/editor-ueberblick.jpg", "assets/anleitung/pin-formular.jpg", "assets/anleitung/online-karte.jpg", "assets/anleitung/eigene-bildkarte.jpg",
    "assets/anleitung/stumme-karte.jpg", "assets/anleitung/uebung-eigenes-bild.jpg", "assets/anleitung/export.jpg", "assets/anleitung/passpunkte.jpg", "assets/anleitung/kartendaten-import.jpg", "css/atlas.css", "css/editor.css", "js/atlas.js", "js/editor.js", "js/georef.js",
    "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css", "vendor/leaflet/LICENSE", "vendor/leaflet/images/layers.png", "vendor/leaflet/images/layers-2x.png",
    "vendor/leaflet/images/marker-icon.png", "vendor/leaflet/images/marker-icon-2x.png", "vendor/leaflet/images/marker-shadow.png",
    "vendor/jszip/jszip.min.js", "vendor/jszip/LICENSE.markdown"];

  async function zipChanges() {
    const zip = new JSZip(), root = zip.folder("interaktiver-atlas");
    root.file("config/atlas-config.js", configJs());
    Object.entries(files).forEach(([p, b]) => root.file(p, b));
    download(await zip.generateAsync({ type: "blob" }), "atlas-aenderungen.zip");
  }
  async function zipFull(state) {
    const zip = new JSZip(), root = zip.folder("interaktiver-atlas");
    const list = CORE.concat(["data/index.js"]).concat(Object.keys(DATA).map((k) => "data/" + k + ".js").filter((p) => !files[p])).concat(assetPaths().filter((p) => !files[p]));
    const missing = [];
    let n = 0;
    for (const p of list) {
      state.textContent = "Sammle Dateien … " + (++n) + "/" + list.length;
      try {
        const res = await fetch(p);
        if (!res.ok) throw new Error(res.status);
        root.file(p, await res.arrayBuffer());
      } catch (e) { missing.push(p); }
    }
    if (missing.length === list.length) throw new Error("offline");
    Object.entries(files).forEach(([p, b]) => root.file(p, b));
    root.file("config/atlas-config.js", configJs());
    state.textContent = "Packe ZIP …";
    download(await zip.generateAsync({ type: "blob", compression: "DEFLATE" }), "interaktiver-atlas.zip");
    return missing;
  }

  function formExport(f) {
    f.append(h("h2", { text: "Prüfen & Exportieren" }));
    const issues = validate();
    if (issues.length) f.append(h("div", { class: "note warn" }, [h("strong", { text: issues.length + " Hinweis(e):" }), h("ul", { class: "issues" }, issues.map((t) => h("li", { text: t })))]));
    else f.append(h("p", { class: "note ok", text: "Keine Probleme gefunden." }));

    f.append(h("h3", { text: "Veröffentlichen" }));
    const state = h("p", { class: "lead" });
    f.append(h("p", { class: "lead", text: "Komplettpaket: der ganze Atlas mit deinen Inhalten. Entpacken und den Ordner auf den Webserver laden." }));
    f.append(h("div", { class: "actions" }, [h("button", { class: "ebtn", type: "button", text: "Komplettpaket (ZIP) herunterladen", onclick: async (e) => {
      e.target.disabled = true;
      try {
        const missing = await zipFull(state);
        state.textContent = missing.length ? "Fertig. Nicht gefunden: " + missing.join(", ") : "Fertig – ZIP wurde heruntergeladen.";
      } catch (err) {
        state.textContent = "";
        f.insertBefore(h("p", { class: "note warn", text: "Das Komplettpaket braucht Zugriff auf die Atlas-Dateien. Öffne den Editor über einen Webserver (z. B. im Ordner „python3 -m http.server“ starten und http://localhost:8000/editor.html aufrufen) – oder nutze das Änderungspaket unten." }), state);
      }
      e.target.disabled = false;
    } })]), state);
    f.append(h("p", { class: "lead", text: "Änderungspaket: nur Konfiguration und hochgeladene Bilder. Über einen bestehenden Atlas-Ordner entpacken (Dateien ersetzen)." }));
    f.append(h("div", { class: "actions" }, [
      h("button", { class: "ebtn ghost", type: "button", text: "Änderungspaket (ZIP)", onclick: zipChanges }),
      h("button", { class: "ebtn ghost", type: "button", text: "Nur atlas-config.js", onclick: () => download(new Blob([configJs()], { type: "text/javascript" }), "atlas-config.js") })
    ]));
    f.append(h("p", { class: "note", text: Object.keys(files).length + " hochgeladene Bilder im Browser gespeichert. Sie bleiben erhalten, bis du den Entwurf verwirfst oder die Browserdaten löschst." }));

    f.append(h("h3", { text: "Importieren & Zurücksetzen" }));
    f.append(h("div", { class: "actions" }, [
      h("button", { class: "ebtn ghost", type: "button", text: "Konfiguration importieren …", onclick: () => {
        const inp = $("#file-import"); inp.value = "";
        inp.onchange = async () => {
          const file = inp.files[0]; if (!file) return;
          try { cfg = parseConfig(await file.text()); normalize(); touch(true); select({ t: "general" }); }
          catch (e) { f.prepend(h("p", { class: "note warn", text: "Die Datei konnte nicht gelesen werden: " + e.message })); }
        };
        inp.click();
      } }),
      armed(h("button", { class: "ebtn ghost", type: "button", text: "Neues leeres Projekt" }), "Neues leeres Projekt", "Wirklich? Aktueller Entwurf wird ersetzt", async () => {
        await idbClear();
        Object.values(objUrls).forEach((u) => URL.revokeObjectURL(u)); objUrls = {}; files = {};
        cfg = { title: "Interaktiver Atlas", subtitle: "", theme: { accent: "#1f5f99" }, pinsVisibleByDefault: true,
          categories: { natur: { label: "Natur", color: "#2e8540" }, kultur: { label: "Sehenswürdigkeit", color: "#c0272d" }, wirtschaft: { label: "Wirtschaft", color: "#1f6fb2" } },
          icons: clone(DEFAULT_ICONS), quiz: { count: 8, prompt: "Wo liegt {name}? Klicke auf die Karte.", toleranceKm: 8 },
          regions: [newRegion([])] };
        touch(true); select({ t: "region", r: 0 });
        $("#ed-status").textContent = "Neues Projekt begonnen.";
      }),
      armed(h("button", { class: "ebtn danger", type: "button", text: "Entwurf verwerfen" }), "Entwurf verwerfen", "Wirklich alles zurücksetzen?", async () => {
        ls.del(DRAFT_KEY); await idbClear();
        Object.values(objUrls).forEach((u) => URL.revokeObjectURL(u)); objUrls = {}; files = {};
        cfg = clone(BASE); normalize(); touch(true); select({ t: "general" });
        $("#ed-status").textContent = "Entwurf verworfen – veröffentlichte Konfiguration geladen.";
      })
    ]));
    f.append(h("p", { class: "lead", text: "Importieren: eine atlas-config.js (oder .json) laden, z. B. von einem Kollegen. „Neues leeres Projekt“ beginnt mit einer einzigen Region und einer Weltkarte. „Verwerfen“ lädt wieder die Konfiguration aus dem Atlas-Ordner." }));
  }

  function parseConfig(text) {
    let c;
    try { c = JSON.parse(text); } catch (e) {
      // atlas-config.js ausführen, aber nur in ein eigenes Objekt schreiben lassen
      const w = {};
      new Function("window", text)(w);
      c = w.ATLAS_CONFIG;
    }
    if (!c || !Array.isArray(c.regions)) throw new Error("Keine Regionen gefunden.");
    return c;
  }

  function normalize() {
    cfg.categories = cfg.categories || {};
    cfg.icons = cfg.icons || clone(DEFAULT_ICONS);
    cfg.regions.forEach((r) => { r.sheets = r.sheets || []; r.pins = r.pins || []; });
  }

  // Kartendaten laden: mitgelieferte (data/index.js), in der Konfiguration verwendete und im Editor erzeugte
  function loadScript(src) {
    return new Promise((res) => { const sc = document.createElement("script"); sc.src = src; sc.onload = sc.onerror = () => res(); document.head.appendChild(sc); });
  }
  async function loadDatasets() {
    const keys = new Set((window.ATLAS_DATASETS || []).map((d) => d.key));
    cfg.regions.forEach((r) => r.sheets.forEach((s) => { if (s.type === "vector" && s.data) keys.add(s.data); }));
    Object.keys(files).forEach((p) => { const m = p.match(/^data\/(.+)\.js$/); if (m) keys.add(m[1]); });
    for (const k of keys) {
      if (files["data/" + k + ".js"]) { delete DATA[k]; await loadScript(resolve("data/" + k + ".js")); }
      else if (!DATA[k]) await loadScript("data/" + k + ".js");
    }
  }

  // ------------------------------------------------------------------ Start
  async function start() {
    const draft = ls.get(DRAFT_KEY);
    cfg = draft && draft.cfg ? draft.cfg : clone(BASE);
    normalize();
    if (draft && draft.saved) $("#ed-status").textContent = "Entwurf vom " + new Date(draft.saved).toLocaleString("de-AT") + " geladen.";
    files = (await idbAll()) || {};
    await loadDatasets();
    frame = $("#preview");
    renderTree();
    renderForm();
    if (frameReady) sendConfig();
    $("#ed-goto-export").addEventListener("click", () => select({ t: "export" }));
  }
  frame = document.getElementById("preview");
  start();
})();
