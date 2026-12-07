/*
 * Georeferenzierung eigener Kartenbilder über Passpunkte (Atlas und Editor).
 *
 * Ein Passpunkt verbindet eine Stelle im Bild (x/y in Pixeln, von links oben) mit ihrer
 * Lage auf der Erde (lat/lng). Aus mindestens 3 Passpunkten wird eine affine Abbildung
 * Bild -> Web-Mercator (Meter) nach der Methode der kleinsten Quadrate berechnet.
 * Sie gleicht Verschiebung, Maßstab, Drehung und Scherung aus und passt damit auch Karten in
 * anderen Projektionen (z. B. Lambert für Österreich) gut an. Die Abweichung je Punkt zeigt,
 * wie gut das gelingt.
 * Abhängigkeit: Leaflet (L.CRS.EPSG3857).
 */
(function () {
  "use strict";

  function usable(points) {
    return (points || []).filter(function (p) {
      return [p.x, p.y, p.lat, p.lng].every(function (v) { return typeof v === "number" && isFinite(v); });
    });
  }

  // 3x3-Gleichungssystem lösen (Gauß mit Pivotsuche)
  function solve3(M, v) {
    var A = M.map(function (r, i) { return r.concat([v[i]]); });
    for (var c = 0; c < 3; c++) {
      var piv = c;
      for (var r = c + 1; r < 3; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-12) return null;
      var t = A[c]; A[c] = A[piv]; A[piv] = t;
      for (r = 0; r < 3; r++) {
        if (r === c) continue;
        var f = A[r][c] / A[c][c];
        for (var k = c; k < 4; k++) A[r][k] -= f * A[c][k];
      }
    }
    return [A[0][3] / A[0][0], A[1][3] / A[1][1], A[2][3] / A[2][2]];
  }

  /*
   * Liefert { affine: [a, b, c, d, e, f] (X = a·x + b·y + c, Y = d·x + e·y + f, Web-Mercator-Meter),
   *           residualsKm: [...], rmsKm, maxKm, count } oder null bei weniger als 3 brauchbaren Punkten.
   */
  function fit(points) {
    var pts = usable(points);
    if (pts.length < 3) return null;
    var N = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bx = [0, 0, 0], by = [0, 0, 0];
    var proj = pts.map(function (p) { return L.CRS.EPSG3857.project(L.latLng(p.lat, p.lng)); });
    // Zahlenwerte klein halten: Bildpunkte relativ zum Mittelpunkt
    var mx = 0, my = 0;
    pts.forEach(function (p) { mx += p.x; my += p.y; });
    mx /= pts.length; my /= pts.length;
    pts.forEach(function (p, i) {
      var row = [p.x - mx, p.y - my, 1];
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) N[r][c] += row[r] * row[c];
        bx[r] += row[r] * proj[i].x;
        by[r] += row[r] * proj[i].y;
      }
    });
    var X = solve3(N, bx), Y = solve3(N, by);
    if (!X || !Y) return null;   // Punkte liegen auf einer Linie
    var aff = [X[0], X[1], X[2] - X[0] * mx - X[1] * my, Y[0], Y[1], Y[2] - Y[0] * mx - Y[1] * my];
    var res = pts.map(function (p, i) {
      var q = toMercator(aff, p.x, p.y);
      var k = Math.cos(p.lat * Math.PI / 180);   // Mercator-Meter -> echte Meter
      return Math.hypot(q.x - proj[i].x, q.y - proj[i].y) * k / 1000;
    });
    var rms = Math.sqrt(res.reduce(function (s, r) { return s + r * r; }, 0) / res.length);
    return { affine: aff, residualsKm: res, rmsKm: rms, maxKm: Math.max.apply(null, res), count: pts.length };
  }

  function toMercator(aff, x, y) { return L.point(aff[0] * x + aff[1] * y + aff[2], aff[3] * x + aff[4] * y + aff[5]); }
  function toLatLng(aff, x, y) { return L.CRS.EPSG3857.unproject(toMercator(aff, x, y)); }
  function cornersBounds(aff, w, h) {
    return L.latLngBounds([toLatLng(aff, 0, 0), toLatLng(aff, w, 0), toLatLng(aff, 0, h), toLatLng(aff, w, h)]);
  }

  // Bildüberlagerung mit beliebiger affiner Lage (gedreht/geschert), auch während der Zoom-Animation
  var AffineOverlay = L.Layer && L.Layer.extend({
    options: { pane: "overlayPane", className: "", opacity: 1 },
    initialize: function (src, width, height, affine, options) {
      L.setOptions(this, options);
      this._src = src; this._w = width; this._h = height; this._aff = affine;
    },
    onAdd: function (map) {
      var img = this._img = L.DomUtil.create("img", "leaflet-image-layer " + (this._zoomAnimated ? "leaflet-zoom-animated " : "") + this.options.className);
      img.style.transformOrigin = "0 0";
      img.style.width = this._w + "px";
      img.style.height = this._h + "px";
      img.style.opacity = this.options.opacity;
      img.alt = "";
      img.src = this._src;
      map.getPane(this.options.pane).appendChild(img);
      this._reset();
    },
    onRemove: function () { L.DomUtil.remove(this._img); },
    getEvents: function () {
      var ev = { zoom: this._reset, viewreset: this._reset };
      if (this._zoomAnimated) ev.zoomanim = this._animateZoom;
      return ev;
    },
    getBounds: function () { return cornersBounds(this._aff, this._w, this._h); },
    bringToBack: function () { if (this._map) L.DomUtil.toBack(this._img); return this; },
    _apply: function (toPoint) {
      var a = this._aff, w = this._w, h = this._h;
      var p0 = toPoint(toLatLng(a, 0, 0)), p1 = toPoint(toLatLng(a, w, 0)), p2 = toPoint(toLatLng(a, 0, h));
      var m = [(p1.x - p0.x) / w, (p1.y - p0.y) / w, (p2.x - p0.x) / h, (p2.y - p0.y) / h, p0.x, p0.y];
      this._img.style.transform = "matrix(" + m.join(",") + ")";
    },
    _reset: function () { var map = this._map; this._apply(function (ll) { return map.latLngToLayerPoint(ll); }); },
    _animateZoom: function (e) { var map = this._map; this._apply(function (ll) { return map._latLngToNewLayerPoint(ll, e.zoom, e.center); }); }
  });

  window.AtlasGeoref = { fit: fit, usable: usable, toLatLng: toLatLng, cornersBounds: cornersBounds, AffineOverlay: AffineOverlay };
})();
