# Interaktiver Atlas – Vorlage

Ein interaktiver Schulatlas für eigene Karten, Bilder und Inhalte. Er läuft im Browser ohne Server und ohne Internet (außer bei Online-Kartenblättern). Man kann ihn in Moodle, H5P, eine Schulwebsite oder eine LMS-Seite einbetten.

Die Funktionen orientieren sich am „Interaktiven Atlas“ von schulbuch.freytagberndt.com (siehe Analyse unten). Code, Karten und Texte sind komplett neu erstellt. Das Demo-Material zeigt die fiktive Region **Musterland** und eine Online-Region **Oberösterreich** auf Grundlage von basemap.at.

```
atlas/
├── index.html              Einstiegsseite (im Browser öffnen)
├── config/atlas-config.js  ALLE Inhalte: Regionen, Kartenblätter, Legenden, Pins, Aufgaben
├── js/atlas.js             Programmlogik (muss für neue Inhalte nicht geändert werden)
├── css/atlas.css           Gestaltung (Farben über :root-Variablen)
├── assets/maps/            Kartenbilder und Vorschaubilder
├── assets/images/          Bilder für die Pin-Popups
├── vendor/leaflet/         Leaflet 1.9.4 (BSD-2-Lizenz), lokal eingebunden
└── tools/                  Generator für das Demo-Material (kann man löschen)
```

## Funktionen

| Funktion | Beschreibung |
|---|---|
| Regionen-Navigation | Beliebig viele Regionen (z. B. Bundesländer, Kontinente, Themen) |
| Kartenblätter | Vorschaubilder unter der Karte, z. B. physische Karte, politische Karte, Stadtplan |
| 3 Kartentypen | `image` = eigene Karte als Bild (PNG/JPG/SVG), `tiles` = Online-Kachelkarte, `picture` = Bild mit Lupe |
| Zoom, Start, Vollbild | Eigene Schaltflächen, Mausrad und Touch-Gesten |
| Pins mit Kategorien | Frei definierbare Kategorien und Farben, einzeln ein- und ausblendbar |
| Popups | Titel, Text, Bild (vergrößerbar), Bildnachweis, Symbol (Wissen / Rätsel / Tipp) |
| Aufgaben im Popup | Frage mit „Lösung anzeigen“ |
| Verknüpfungen | Pin-Button öffnet ein anderes Kartenblatt, z. B. „Zum Stadtplan“ |
| Planquadrate | Automatisch erzeugtes Raster (A–H / 1–6), Anzeige beim Überfahren |
| Suche | Nach Orten (auch in anderen Regionen) und Planquadraten („C 4“) |
| Zeichnen & Messen | Punkt, Text, Strecke (mit km), Fläche (mit km²), Freihand, Radierer, 5 Farben. Zeichnungen werden je Kartenblatt im Browser gespeichert |
| Quiz „Orte finden“ | Ort wird genannt, Schüler/innen klicken. Rückmeldung mit Entfernung und Punktestand |
| Legende | Pro Kartenblatt in der Konfiguration definiert, plus automatische Pin-Legende |
| Lupe | Für Bild-Kartenblätter (z. B. Stadtplanausschnitt) |
| Drucken | Druckansicht ohne Bedienelemente |
| Einbettung | `index.html?embed=1` blendet Kopfzeile und Regionsleiste aus |
| Direktlinks | `index.html#musterland/politisch` öffnet Region und Kartenblatt direkt |
| Bearbeitungsmodus | `index.html?edit=1`: Klick in die Karte zeigt die Koordinaten für neue Pins |
| Mobil | Passt sich an Smartphone und Tablet an |

## Eigene Inhalte einbauen

1. **Karte als Bild** nach `assets/maps/` kopieren, z. B. einen Scan oder einen Export aus QGIS oder Illustrator. PNG, JPG oder SVG funktionieren. Für scharfes Zoomen sind 3000–6000 px Breite gut.
2. In `config/atlas-config.js` ein Kartenblatt anlegen:
   ```js
   { id: "relief", label: "Relief", type: "image",
     src: "assets/maps/meine-karte.jpg", width: 4000, height: 2800,
     metersPerPixel: 25,          // optional: für Strecken- und Flächenmessung
     grid: { cols: 10, rows: 7 }, // optional: Planquadrate
     legend: [ { type: "area", color: "#a8ce8c", label: "Tiefland" } ] }
   ```
   `width` und `height` müssen der Pixelgröße des Bildes entsprechen. `metersPerPixel` errechnet man aus der Maßstabsleiste der Karte: Meter geteilt durch Pixel.
3. **Pins hinzufügen**: `index.html?edit=1` öffnen und in die Karte klicken. Die Koordinaten (`x: …, y: …`) werden in die Zwischenablage kopiert. Dann einen Eintrag in `pins` anlegen:
   ```js
   { category: "natur", icon: "frage", name: "Spiegelsee", x: 600, y: 985,
     title: "…", text: "…", image: "assets/images/foto.jpg", credit: "Foto: …",
     task: { question: "…", answer: "…" },
     sheets: ["physisch"] }       // optional: Pin nur auf bestimmten Kartenblättern
   ```
4. **Online-Karten** (`type: "tiles"`) brauchen `url`, `attribution`, `center`, `zoom` und `bounds`. Bei Online-Kartenblättern stehen die Pins in `lat` und `lng`. basemap.at (Österreich, CC BY 4.0) und OpenStreetMap sind als Beispiel enthalten.
5. **Farben und Logo**: `--accent` in `css/atlas.css` ändern, Titel in der Konfiguration.

Hinweis: Wenn man `index.html` direkt per Doppelklick öffnet (`file://`), funktioniert alles. Grund: Die Konfiguration ist eine JS-Datei und keine JSON-Datei, die nachgeladen werden müsste.

## Technische Voraussetzungen

- **Server**: Jeder Webserver, der statische Dateien ausliefert, z. B. Apache, nginx, IIS, Schul-Webspace, GitHub Pages oder Netlify. Kein PHP, keine Datenbank, kein Node.js und kein Build-Schritt nötig.
- **HTTPS** wird empfohlen. Nur damit funktioniert im Bearbeitungsmodus das automatische Kopieren der Koordinaten.
- **MIME-Typ** `image/svg+xml` für `.svg`. Bei gängigen Servern ist das voreingestellt. Unter IIS muss man es eventuell ergänzen.
- **Browser**: aktuelle Versionen von Chrome, Edge, Firefox und Safari, auch auf Tablets und Smartphones.
- **Internet**: Eigene Bildkarten und Leaflet liegen im Paket, dafür ist also kein Internet nötig. Nur Online-Kartenblätter (`type: "tiles"`) laden Kacheln von basemap.at bzw. OpenStreetMap.
- **Speicher**: Zeichnungen werden im `localStorage` des jeweiligen Browsers gespeichert. Sie sind nicht zentral gesichert und werden nicht zwischen Geräten geteilt.
- **Lokal testen**: `python3 -m http.server` im Ordner `atlas/` starten und `http://localhost:8000` öffnen. Ein Doppelklick auf `index.html` funktioniert ebenfalls.

## Veröffentlichen

- **Webserver, Schul-Website oder GitHub Pages**: den Ordner `atlas/` hochladen. Der Ordner `tools/` wird online nicht gebraucht.
- **Moodle**: den Ordner als ZIP über die Aktivität „Datei“ oder „Verzeichnis“ hochladen, oder als iframe einbinden.
- **H5P oder andere Plattformen**: per iframe einbetten, z. B. `…/atlas/index.html?embed=1#musterland/physisch`.

## Analyse der Vorlage (schulbuch.freytagberndt.com – Interaktiver Atlas Oberösterreich)

Grundlage ist der ausgelieferte Quellcode vom 1. Dezember 2026.

**Technik:** WordPress-Theme „schulbuchLasso“ mit jQuery 2.1.3 und Modernizr. Ein Webpack-Bundle enthält **Leaflet** und **Leaflet.draw 1.0.4**, ein Fullscreen-Plugin und drei eigene Module (`interaktiveKarte.js`, `mapSetting.js`, `schulbuchLasso.js`). Die Kartenkacheln kommen von einem eigenen TMS-Server (`tile{1-3}.freytagberndt.com/TMS/1.0.0/shk_oebv/<KARTE>/{z}/{x}/{y}.png`). Die Luftbilder kommen von basemap.at (Orthofoto 30 cm). Grenzen, Raster und Pins sind GeoJSON-Dateien pro Bundesland, z. B. `OOE_BL_redPins.geojson` und `OOE_BL_grid_p.geojson`.

**Aufbau und Funktionen:**
- Navigation: Welt, Österreich und 9 Bundesländer. Jede Region hat eine eigene Seite mit Startausschnitt, Zoomgrenzen und Bounding-Box in `mapSetting.js`.
- Kartenkarussell mit 3 Blättern: *Physische Karte* (`OOE_PHY`), *Politische Karte* (`OOE_POL`) und *Stadtplanausschnitt* (statisches PNG mit Lupe).
- Bedienelemente: Zoom +/−, Start, Vollbild, Legende (Bild-Overlay) und Pin-Menü mit zwei Kategorien: grün „Natur“ und rot „Sehenswürdigkeit“. Blaue Pins sind im Code vorgesehen, für Oberösterreich fehlt aber die Datei (HTTP 404).
- Basiskarten-Umschalter zwischen Schulatlas-Karte und Luftbild. Beim Luftbild werden zusätzlich eine Maske und eine Grenzlinie eingeblendet.
- Planquadrate: Polygone mit dem Feld `Suchfeld` (z. B. „D 1“) werden beim Überfahren gelb hervorgehoben und oben angezeigt.
- Zeichnen mit Leaflet.draw: Linie, Fläche, Punkt sowie Bearbeiten und Löschen, auf Deutsch beschriftet.
- Pins: 8 grüne und 8 rote. Popups mit Symbol (Glühbirne, Rufzeichen, Fragezeichen), Titel, Kurztext, Foto (Getty Images / iStock) und Bildnachweis.
- Bei minimalem Zoom ist das Verschieben der Karte gesperrt.

**Auffälligkeiten im Original:**
- Die Legende lädt fest `SLBG_Leg.png`, also in allen Bundesländern die Salzburger Legende.
- Der Fall „Niederoesterrreich“ (drei „r“) greift nie. Niederösterreich funktioniert trotzdem nur, weil NOE auch der Standardwert ist.
- Die Luftbild-Kacheln werden über `http://` geladen. Das kann auf HTTPS-Seiten als Mixed Content blockiert werden.
- Es gibt keine Suche, keine Messfunktion, kein Quiz, keine Aufgaben mit Lösung und keine Speicherung der Zeichnungen. Die Seite ist kaum für Mobilgeräte angepasst: Alle Bedienelemente sind fix positioniert.

Diese Vorlage übernimmt das Bedienkonzept. Die genannten Punkte sind hier gelöst oder ergänzt.

## Lizenzen

- Leaflet: BSD-2-Clause (`vendor/leaflet/LICENSE`)
- Demo-Karten und Illustrationen (Musterland): eigene, frei erfundene Platzhalter
- basemap.at: CC BY 4.0, Quellenangabe in der Karte. OpenStreetMap: ODbL
- Für echte Projekte müssen die Rechte an eigenen Karten und Fotos geklärt sein.
