# Interaktiver Atlas – Vorlage

Ein interaktiver Schulatlas für eigene Karten, Bilder und Inhalte. Er läuft im Browser ohne Server und ohne Internet (außer bei Online-Kartenblättern). Man kann ihn in Moodle, H5P, eine Schulwebsite oder eine LMS-Seite einbetten. Inhalte bearbeitet man im **Editor** (`editor.html`), ohne Programmierkenntnisse.

Die Funktionen orientieren sich am „Interaktiven Atlas“ von schulbuch.freytagberndt.com (siehe Analyse unten). Code, Karten und Texte sind komplett neu erstellt. Enthalten sind:
- **Niederösterreich** mit physischer Karte (Relief), politischer Karte (Bezirke), stummer Karte mit Beschriftungsübung sowie Basiskarte und Luftbild (online), dazu 15 Pins mit Texten und Aufgaben
- **Oberösterreich** und **Salzburg** ebenso mit physischer, politischer und stummer Karte (Vektordaten) sowie Online-Karten und Beispiel-Pins

```
atlas/
├── index.html              Atlas (im Browser öffnen)
├── editor.html             Editor: Inhalte bearbeiten, Bilder hochladen, exportieren
├── anleitung.html          Anleitung für den Editor (mit Screenshots)
├── config/atlas-config.js  ALLE Inhalte: Regionen, Kartenblätter, Pins, Aufgaben, Quiz
├── data/index.js           Liste der mitgelieferten Kartendaten
├── data/noe.js, oberoesterreich.js, salzburg.js  Kartendaten (Grenzen, Bezirke, Flüsse, Seen, Orte, Berge) – werden erst beim Öffnen eines Blatts geladen
├── js/atlas.js, editor.js  Programmlogik (muss für neue Inhalte nicht geändert werden)
├── js/georef.js            Einpassen eigener Kartenbilder über Passpunkte
├── css/                    Gestaltung (Farben über :root-Variablen)
├── assets/maps/            Relief, Kartenbilder, Vorschaubilder
├── assets/images/          Bilder für die Pin-Popups (derzeit Platzhalter-Illustrationen)
├── vendor/                 Leaflet 1.9.4 (BSD-2) und JSZip 3.10.1 (MIT), lokal eingebunden
└── tools/                  Skripte zum Erzeugen der Kartendaten (online nicht nötig)
```

## Funktionen

| Funktion | Beschreibung |
|---|---|
| Regionen-Navigation | Beliebig viele Regionen (Bundesländer, Länder, Themen) |
| Kartenblätter | Vorschaubilder unter der Karte, z. B. physisch, politisch, stumm, Luftbild |
| 4 Kartentypen | `vector` = Kartendaten mit Ebenen, `image` = eigene Karte als Bild, `tiles` = Online-Kachelkarte, `picture` = Bild mit Lupe |
| Ebenen | Relief, Grenzen, Bezirke, Flüsse, Seen, Städte, Berge, Landschaften einzeln ein-/ausblenden |
| **Stumme Karte** | Vektorkarte ohne Beschriftung (`blank: true`); Beschriftungen lassen sich als Lösung einblenden |
| **Beschriftungsübung** | Namen per Ziehen (oder Antippen) an die richtige Stelle legen: Städte, Flüsse, Berge, Landschaften, Bezirke oder Pins. Punktestand, Tipp mit Planquadrat nach 2 Fehlversuchen, „Lösung zeigen“ |
| Quiz „Orte finden“ | Pins und/oder Kartenobjekte (z. B. Bezirkshauptorte) suchen; eigene Fragetexte; Fenster verschiebbar, nichts wird verdeckt |
| Pins mit Kategorien | Frei definierbare Kategorien und Farben, filterbar |
| Popups | Titel, Text, Bild (vergrößerbar), Bildnachweis, Symbol, Aufgabe mit Lösung, Knopf zu einem anderen Kartenblatt |
| Planquadrate | Automatisches Raster (A–H / 1–6) |
| Suche | Pins, Städte, Flüsse, Berge, Bezirke und Planquadrate („C 4“) |
| Zeichnen & Messen | Punkt, Text, Strecke (km), Fläche (km²), Freihand, Radierer; wird pro Kartenblatt im Browser gespeichert |
| Legende | Pro Kartenblatt; bei Vektorkarten automatisch aus den Ebenen |
| Vollbild, Drucken, Mobil | Druckansicht ohne Bedienelemente; Smartphone- und Tablet-Ansicht |
| Einbettung & Direktlinks | `index.html?embed=1#noe/stumm` |
| **Eigene Karten einpassen** | Verlagskarten (JPG/PNG) über Passpunkte georeferenzieren – auch gedreht oder in Lambert-Projektion; danach gelten dieselben Pins wie auf allen Karten der Region |
| **Eigenes Hintergrundbild** | Eigene (z. B. unbeschriftete) Karte unter den Ebenen einer Vektorkarte |
| **Kacheln** | Sehr große Kartenbilder in 512-px-Kacheln zerlegen (im Editor oder mit `tools/make_tiles.py`) |
| **GeoJSON-Import** | Eigene Vektordaten (Grenzen, Bezirke, Flüsse, Orte …) im Editor zu einem Kartendatensatz machen |

## Der Editor (`editor.html`)

**Ausführliche Schritt-für-Schritt-Anleitung:** [`anleitung.html`](anleitung.html) (im Browser öffnen; auch im Editor oben verlinkt).

Links die Inhalte (Allgemein, Kategorien, Regionen mit Kartenblättern und Pins), in der Mitte das Formular, rechts die **Live-Vorschau** des echten Atlas.

- **Pins**: Text, Bild, Aufgabe, Quizfrage eingeben. „Auf der Karte setzen“ und in die Vorschau klicken setzt die Position.
- **Bilder hochladen**: Fotos für Pins, eigene Kartenbilder (Breite/Höhe werden übernommen), Vorschaubilder. Sie werden im Browser gespeichert und beim Export mitgepackt.
- **Kartenblätter**: Art wählen; bei Vektorkarten Ebenen, Relief, „stumme Karte“, farbige Bezirke und Beschriftungsübungen einstellen; bei Online-Karten Dienst wählen und den Ausschnitt aus der Vorschau übernehmen.
- **Eigene Kartenbilder**: Lage „ohne“ (Pixel), „Passpunkte“ (Ort aus der Liste wählen und im Bild anklicken; Abweichung je Punkt in km) oder „Bildränder“. Große Bilder per Knopf in Kacheln zerlegen.
- **Kartendaten**: „+ Import“ legt aus GeoJSON-Dateien (WGS 84) einen eigenen Datensatz an, mit Feldzuordnung je Ebene und automatisch angelegten Kartenblättern (Karte, politisch, stumm mit Übungen). Er wird als `data/<key>.js` exportiert.
- **Quiz**: Anzahl der Fragen, Toleranz, Fragetext global, pro Blatt und pro Pin.
- **Speichern**: Der Entwurf wird automatisch im Browser gespeichert. „Prüfen & Exportieren“ zeigt fehlende Angaben und bietet:
  - **Komplettpaket (ZIP)** – der ganze Atlas mit deinen Inhalten, fertig zum Hochladen. Dafür den Editor über einen Webserver öffnen (siehe unten).
  - **Änderungspaket (ZIP)** – nur `config/atlas-config.js` und hochgeladene Bilder, zum Entpacken über einen bestehenden Atlas-Ordner. Funktioniert auch beim Öffnen per Doppelklick.
  - **Konfiguration importieren** – z. B. die Datei einer Kollegin.

Der Editor ist für die Arbeit am Computer gedacht. Er speichert nichts auf dem Server: Wer veröffentlichen will, lädt das ZIP hoch. Den Editor kann man vor dem Hochladen auch löschen, wenn Schüler/innen ihn nicht sehen sollen.

## Inhalte ohne Editor ändern

Alles steht in `config/atlas-config.js` (mit Kommentaren). Koordinaten: `lat`/`lng` für Vektor-, Online- und georeferenzierte Karten, `x`/`y` (Pixel von links oben) für eigene Bildkarten. Mit `index.html?edit=1` zeigt ein Klick in die Karte die Koordinaten.

Weitere Bundesländer oder Länder: Für eine eigene Karte reicht ein Bild (`type: "image"`) oder eine Online-Karte. Vektorkarten entstehen per GeoJSON-Import im Editor oder mit `tools/build_region_data.py` (siehe unten).

Eigene Kartenbilder in der Konfiguration:
- **Passpunkte**: `georef: { points: [{ name, x, y, lat, lng }, …] }` plus `width`/`height`. Aus mindestens 3 Punkten wird eine affine Abbildung Bild → Web-Mercator berechnet (kleinste Quadrate).
- **Kacheln**: `src: "<ordner>/preview.jpg"`, `tiles: { path: "<ordner>", levels: K, size: 512 }`. Aufbau `<ordner>/<stufe>/<x>/<y>.jpg`, Stufe K = Originalgröße, Randkacheln als PNG. Erzeugen: `python3 tools/make_tiles.py karte.tif assets/maps/tiles/name` (Pillow).
- **Hintergrund einer Vektorkarte**: `backgroundImage: { src, width, height, opacity, georef }` am Kartenblatt.

## Technische Voraussetzungen

- **Server**: Jeder Webserver, der statische Dateien ausliefert, z. B. Apache, nginx, IIS, Schul-Webspace, GitHub Pages oder Netlify. Kein PHP, keine Datenbank, kein Node.js und kein Build-Schritt nötig.
- **HTTPS** wird empfohlen. Nur damit funktioniert im Bearbeitungsmodus das automatische Kopieren der Koordinaten.
- **MIME-Typ** `image/svg+xml` für `.svg`. Bei gängigen Servern ist das voreingestellt. Unter IIS muss man es eventuell ergänzen.
- **Browser**: aktuelle Versionen von Chrome, Edge, Firefox und Safari, auch auf Tablets und Smartphones.
- **Internet**: Karten, Daten und Bibliotheken liegen im Paket. Nur Online-Kartenblätter (`type: "tiles"`) laden Kacheln von basemap.at bzw. OpenStreetMap.
  basemap.at liefert nur Kacheln für Österreich; außerhalb bleibt die Karte leer. Fällt basemap.at ganz aus, springt OpenStreetMap ein – aber nur, wenn der Atlas über einen Webserver läuft. OpenStreetMap verlangt die Herkunftsangabe einer Webseite und sperrt lokal geöffnete Dateien („Access blocked“).
- **Speicher**: Zeichnungen und der Editor-Entwurf liegen im Browser (`localStorage`, IndexedDB). Sie sind nicht zentral gesichert und werden nicht zwischen Geräten geteilt.
- **Lokal testen**: `python3 -m http.server` im Ordner `atlas/` starten und `http://localhost:8000` (Atlas) bzw. `http://localhost:8000/editor.html` öffnen. Ein Doppelklick auf `index.html` funktioniert ebenfalls.

## Veröffentlichen

- **Webserver, Schul-Website oder GitHub Pages**: den Ordner hochladen. `tools/` wird online nicht gebraucht.
- **Moodle**: den Ordner als ZIP über die Aktivität „Datei“ oder „Verzeichnis“ hochladen, oder als iframe einbinden.
- **H5P oder andere Plattformen**: per iframe einbetten, z. B. `…/atlas/index.html?embed=1#noe/stumm`.

## Kartendaten (Vektorkarten) erzeugen

Mitgeliefert sind **Niederösterreich**, **Oberösterreich** und **Salzburg**. Sie entstehen mit einem Skript und einer Einstellungsdatei pro Bundesland:

```bash
python3 atlas/tools/build_region_data.py --region atlas/tools/regions/salzburg.json --cache ./geo-cache
```

Das Skript lädt die Quelldaten herunter (beim ersten Lauf, danach aus dem Cache) und schreibt `data/<key>.js`, `assets/maps/<key>-relief.jpg` und zwei Vorschaubilder und trägt das Gebiet in `data/index.js` ein. Im Editor steht es dann bei „Kartendaten“ zur Auswahl; Atlas und Editor laden `data/<key>.js` erst, wenn ein Blatt es braucht.

**Für ein weiteres Bundesland** legt man eine Einstellungsdatei an (Vorlage: `regions/salzburg.json`). Automatisch passieren Relief, Grenzen, Bezirke und große Flüsse. Von Hand festgelegt werden:
- welche Orte auf die Karte kommen (Gemeindenamen wie bei Statistik Austria),
- je Fluss ein Punkt am Fluss (der Verlauf wird aus dem Höhenmodell berechnet),
- Berge mit amtlicher Höhe, Seen mit Seehöhe, Landschaftsnamen und die Beschriftung der Nachbarn.

Das Skript prüft vieles selbst und meldet Abweichungen: Gipfel, deren Höhe nicht zum Höhenmodell passt, werden weggelassen; Seen, die nicht gefunden werden, und falsch liegende Nachbarnamen ebenso. Das Ergebnis sollte man trotzdem einmal mit einer Karte vergleichen.

Quellen und Genauigkeit:
- **Landes- und Bezirksgrenzen, Orte**: Statistik Austria, Gebietsstand 2021 (CC BY 4.0), vereinfacht von Flooh Perlot. Orte liegen im Schwerpunkt der Gemeindefläche, also nicht exakt im Ortszentrum.
- **Große Flüsse und Seen**: Natural Earth (gemeinfrei), z. B. Donau, March, Neusiedler See, Attersee.
- **Relief, weitere Flüsse und Seen**: Höhenmodell der AWS Terrain Tiles (SRTM, EU-DEM © Copernicus), ca. 100 m Auflösung. Flüsse wie Kamp, Ybbs, Salzach oder Saalach sind per Abflussanalyse berechnet; Seen wie Zeller See oder Wolfgangsee sind als ebene Flächen auf der Seehöhe erkannt. Beides liegt richtig, ist aber vereinfacht und keine amtliche Gewässergeometrie; kleine Seen wirken etwas kleiner als in Wirklichkeit.
- **Berge**: amtliche Höhen; die Lage wurde am Höhenmodell geprüft.
- **Andere Länder**: Das Skript nutzt die österreichischen Grenzdaten. Für andere Länder müsste es um eine andere Grenzquelle erweitert werden (z. B. Natural Earth); Relief, Flüsse und Seen funktionieren weltweit.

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

- Leaflet: BSD-2-Clause (`vendor/leaflet/LICENSE`); JSZip: MIT oder GPLv3 (`vendor/jszip/LICENSE.markdown`)
- Grenzen: Statistik Austria (CC BY 4.0); Gewässer: Natural Earth (gemeinfrei); Relief: AWS Terrain Tiles (SRTM, EU-DEM © Copernicus). Die Quellenangabe steht in der Karte und in der Legende.
- Pin-Illustrationen: eigene, einfache Platzhalter. Für den Einsatz durch eigene Fotos ersetzen.
- basemap.at: CC BY 4.0, Quellenangabe in der Karte. OpenStreetMap: ODbL
- Für echte Projekte müssen die Rechte an eigenen Karten und Fotos geklärt sein.
