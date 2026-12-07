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
  function pinFits(p, sh) {
    if (!sh || sh.type === "picture") return false;
    if (p.sheets && p.sheets.length && !p.sheets.includes(sh.id)) return false;
    const pixel = sh.type === "image" && !sh.bounds;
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
      const cur = s.t === sel.t && s.r === sel.r && s.s === sel.s && s.p === sel.p;
      return h("li", {}, [h("button", { class: "tn " + (extra && extra.cls || ""), type: "button", "aria-current": cur ? "true" : "false",
        onclick: () => select(s) }, [extra && extra.dot ? h("span", { class: "dot", style: "background:" + extra.dot }) : null, label, extra && extra.small ? h("small", { text: extra.small }) : null])]);
    };
    const head = (txt, addLabel, onAdd) => h("li", { class: "tree-h" }, [txt, onAdd ? h("button", { class: "tadd", type: "button", text: addLabel, onclick: onAdd }) : null]);
    ul.append(head("Atlas"));
    ul.append(node("Allgemein", { t: "general" }));
    ul.append(node("Kategorien", { t: "categories" }, { small: String(Object.keys(cfg.categories || {}).length) }));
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
    const forms = { general: formGeneral, categories: formCategories, region: formRegion, sheet: formSheet, pin: formPin, export: formExport };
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
    vector: ["data", "layers", "hiddenLayers", "background", "districtFill", "blank", "exercise", "extraZoomLevels"],
    image: ["src", "width", "height", "metersPerPixel", "extraZoomLevels", "bounds", "quizTolerance", "attribution", "exercise"],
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
    if (ds.background) f.append(fCheck("Relief (Höhenschichten) im Hintergrund", () => s.background !== false, (v) => { if (v) delete s.background; else s.background = false; }));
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
    f.append(fImage("Kartenbild", s, "src", { onImage: (w, hgt) => { s.width = w; s.height = hgt; renderForm(); }, help: "PNG, JPG oder SVG. Breite und Höhe werden beim Hochladen automatisch übernommen." }));
    f.append(h("div", { class: "grid2" }, [fText("Breite (px)", s, "width", { num: true, min: 1 }), fText("Höhe (px)", s, "height", { num: true, min: 1 })]));
    f.append(h("div", { class: "grid2" }, [
      fText("Meter pro Pixel", s, "metersPerPixel", { num: true, step: "any", help: "Für Strecken- und Flächenmessung." }),
      fText("Zusätzliche Zoomstufen", s, "extraZoomLevels", { num: true, min: 0, ph: "3" })]));
    f.append(fCheck("Georeferenziert (Lage in Breite/Länge bekannt)", () => !!s.bounds, (v) => { if (v) s.bounds = [[47, 9.5], [49, 17]]; else delete s.bounds; renderForm(); },
      "Dann gelten für Pins lat/lng statt x/y, und Online-Pins der Region passen auf dieses Blatt."));
    if (s.bounds) boundsFields(f, s, "Bildränder (Süd, West, Nord, Ost)");
    else f.append(fText("Quiz-Toleranz (px, optional)", s, "quizTolerance", { num: true, min: 1 }));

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
      r.sheets.forEach((s) => { add(s.src); add(s.thumb); if (s.type === "vector" && DATA[s.data] && DATA[s.data].background) add(DATA[s.data].background.src); });
      (r.pins || []).forEach((p) => add(p.image));
    });
    return Array.from(set);
  }
  const CORE = ["index.html", "editor.html", "anleitung.html", "README.md",
    "assets/anleitung/editor-ueberblick.jpg", "assets/anleitung/pin-formular.jpg", "assets/anleitung/online-karte.jpg", "assets/anleitung/eigene-bildkarte.jpg",
    "assets/anleitung/stumme-karte.jpg", "assets/anleitung/uebung-eigenes-bild.jpg", "assets/anleitung/export.jpg", "css/atlas.css", "css/editor.css", "js/atlas.js", "js/editor.js",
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
