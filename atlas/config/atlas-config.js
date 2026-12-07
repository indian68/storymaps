/*
 * ============================================================================
 *  KONFIGURATION – Interaktiver Atlas
 * ============================================================================
 *  In dieser Datei stehen ALLE Inhalte: Regionen, Kartenblätter, Legenden,
 *  Pins (Texte, Bilder, Aufgaben) und Quiz-Einstellungen.
 *  Bequemer geht es mit dem Editor: editor.html im Browser öffnen.
 *
 *  Koordinaten:
 *   - Eigene Bildkarten ohne Georeferenz (type "image" ohne bounds):
 *     x / y in Pixeln des Kartenbildes, gemessen von links oben.
 *   - Alle anderen Karten: lat / lng (Breite / Länge, WGS84).
 *   Tipp: index.html?edit=1 öffnen und in die Karte klicken.
 *
 *  Kartenblatt-Typen:
 *   - "vector"  Kartendaten aus data/*.js mit Ebenen (Grenzen, Flüsse, Orte …).
 *               Mit blank: true wird daraus eine stumme Karte, mit exercise eine
 *               Beschriftungsübung.
 *   - "image"   eigene Karte als Bild (PNG/JPG/SVG)
 *   - "tiles"   Online-Kachelkarte (z. B. basemap.at, OpenStreetMap)
 *   - "picture" statisches Bild mit Lupe
 * ============================================================================
 */
window.ATLAS_CONFIG = {
  title: "Interaktiver Atlas",
  subtitle: "Niederösterreich, Oberösterreich und Salzburg – digitales Kartenmaterial",
  theme: { accent: "#1f5f99" },

  // Pin-Kategorien (Farbe = Pinfarbe, Label = Anzeige im Filter/Legende)
  categories: {
    natur:      { label: "Natur",            color: "#2e8540" },
    kultur:     { label: "Sehenswürdigkeit", color: "#c0272d" },
    wirtschaft: { label: "Wirtschaft",       color: "#1f6fb2" }
  },

  // Symbol im Pin und im Popup
  icons: {
    info:  { symbol: "i", label: "Wissen" },
    frage: { symbol: "?", label: "Rätsel" },
    tipp:  { symbol: "!", label: "Tipp" }
  },

  pinsVisibleByDefault: true,

  // Quiz „Orte finden“ (kann pro Region und pro Kartenblatt überschrieben werden)
  quiz: { count: 8, prompt: "Wo liegt {name}? Klicke auf die Karte.", toleranceKm: 8 },

  regions: [
    // ------------------------------------------------------------------ Niederösterreich
    {
      id: "noe",
      name: "Niederösterreich",
      description: "Physisch, politisch, stumme Karte",
      sheets: [
        {
          id: "physisch",
          label: "Physische Karte",
          type: "vector",
          data: "noe",
          layers: ["nachbarn", "seen", "fluesse", "land", "gipfel", "landschaften", "orte", "nachbarnamen"],
          grid: { cols: 8, rows: 6 }
        },
        {
          id: "politisch",
          label: "Politische Karte",
          type: "vector",
          data: "noe",
          background: false,
          districtFill: true,
          thumb: "assets/maps/noe-thumb-politisch.svg",
          layers: ["nachbarn", "seen", "bezirke", "fluesse", "land", "orte", "nachbarnamen"],
          grid: { cols: 8, rows: 6 },
          quiz: { pins: false, layers: ["orte"], minRank: 2, prompt: "Wo liegt der Bezirkshauptort {name}?" }
        },
        {
          id: "stumm",
          label: "Stumme Karte",
          type: "vector",
          data: "noe",
          blank: true,
          pins: false,
          thumb: "assets/maps/noe-thumb-stumm.svg",
          layers: ["nachbarn", "seen", "bezirke", "fluesse", "land", "gipfel", "landschaften", "orte"],
          hiddenLayers: ["bezirke"],
          grid: { cols: 8, rows: 6 },
          quiz: { pins: false, layers: ["orte", "gipfel"], minRank: 2 },
          exercise: {
            sets: [
              { label: "Städte", layer: "orte", minRank: 2 },
              { label: "Flüsse", layer: "fluesse" },
              { label: "Berge", layer: "gipfel" },
              { label: "Landschaften", layer: "landschaften" },
              { label: "Bezirke", layer: "bezirke" }
            ]
          }
        },
        {
          id: "basiskarte",
          label: "Basiskarte (online)",
          type: "tiles",
          thumb: "assets/maps/thumb-online-karte.svg",
          url: "https://mapsneu.wien.gv.at/basemap/geolandbasemap/normal/google3857/{z}/{y}/{x}.png",
          attribution: 'Grundkarte: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)',
          fallbackUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          fallbackAttribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
          center: [48.22, 15.76], zoom: 8, minZoom: 7, maxZoom: 16,
          bounds: [[47.4231, 14.4533], [49.0212, 17.064]],
          grid: { cols: 8, rows: 6 },
          legend: [{ type: "note", label: "Kartengrundlage: basemap.at – Verwaltungsgrundkarte von Österreich." }]
        },
        {
          id: "luftbild",
          label: "Luftbild (online)",
          type: "tiles",
          thumb: "assets/maps/thumb-online-orthofoto.svg",
          url: "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg",
          attribution: 'Orthofoto: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)',
          center: [48.22, 15.76], zoom: 8, minZoom: 7, maxZoom: 18,
          bounds: [[47.4231, 14.4533], [49.0212, 17.064]],
          legend: [{ type: "note", label: "Luftbild (Orthofoto) mit 30 cm Bodenauflösung: basemap.at." }]
        }
      ],

      pins: [
        // --- Natur ---------------------------------------------------------
        {
          category: "natur", icon: "tipp", name: "Wachau", lat: 48.4089, lng: 15.516,
          title: "Wachau: Welterbe an der Donau",
          text: "Die Wachau ist das Donautal zwischen Melk und Krems. Weinberge auf Steinterrassen, Marillengärten und alte Orte wie Dürnstein prägen die Landschaft. Seit 2000 ist die Wachau UNESCO-Welterbe.",
          image: "assets/images/fluss.svg", credit: "Platzhalter-Illustration",
          task: { question: "Welche Frucht ist in der Wachau besonders bekannt?", answer: "Die Marille (Aprikose)." }
        },
        {
          category: "natur", icon: "tipp", name: "Schneeberg", lat: 47.7675, lng: 15.8045,
          title: "Schneeberg: Der höchste Berg Niederösterreichs",
          text: "Mit 2076 m ist der Schneeberg der höchste Berg Niederösterreichs. Von Puchberg fährt eine Zahnradbahn hinauf. Quellwasser aus dem Gebiet von Rax und Schneeberg fließt über die I. Wiener Hochquellenleitung bis nach Wien.",
          image: "assets/images/berge.svg", credit: "Platzhalter-Illustration",
          quizQuestion: "Wo liegt der höchste Berg Niederösterreichs, der {name}?"
        },
        {
          category: "natur", icon: "info", name: "Ötscher", lat: 47.8615, lng: 15.2058,
          title: "Ötscher: Der Berg im Mostviertel",
          text: "Der Ötscher (1893 m) ist der markanteste Berg im Mostviertel. In den Ötschergräben haben Bäche tiefe Schluchten in den Kalkstein gegraben.",
          image: "assets/images/berge.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "natur", icon: "frage", name: "Dürrenstein", lat: 47.8551, lng: 15.0197,
          title: "Wildnisgebiet Dürrenstein: Urwald in Niederösterreich",
          text: "Im Wildnisgebiet Dürrenstein-Lassingtal südlich von Lunz am See liegt der Rothwald, einer der größten Urwaldreste Mitteleuropas. Hier greift der Mensch nicht ein: Umgestürzte Bäume bleiben liegen.",
          image: "assets/images/wald.svg", credit: "Platzhalter-Illustration",
          task: { question: "Warum ist liegendes Totholz für den Wald wichtig?", answer: "Es ist Lebensraum und Nahrung für Pilze, Käfer und viele andere Lebewesen und wird mit der Zeit zu neuem Boden." }
        },
        {
          category: "natur", icon: "info", name: "Thayatal", lat: 48.8283, lng: 15.8472,
          title: "Nationalpark Thayatal: Natur ohne Grenzen",
          text: "Die Thaya hat sich hier tief in das Gestein eingegraben. Der Nationalpark Thayatal grenzt direkt an den tschechischen Nationalpark Podyjí. Hardegg gilt als kleinste Stadt Österreichs.",
          image: "assets/images/fluss.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "natur", icon: "frage", name: "Donau-Auen", lat: 48.1483, lng: 16.7062,
          title: "Nationalpark Donau-Auen: Wo die Donau noch frei fließt",
          text: "Zwischen Wien und der Grenze zur Slowakei fließt die Donau ohne Kraftwerk. Die Au wird regelmäßig überschwemmt und ist Lebensraum für Biber, Eisvögel und Seeadler.",
          image: "assets/images/see.svg", credit: "Platzhalter-Illustration",
          task: { question: "Warum ist es für eine Au wichtig, dass sie überschwemmt wird?", answer: "Das Hochwasser bringt Nährstoffe und Sand, schafft neue Lebensräume, und viele Tiere und Pflanzen sind daran angepasst." }
        },
        // --- Sehenswürdigkeiten -------------------------------------------
        {
          category: "kultur", icon: "info", name: "St. Pölten", lat: 48.1995, lng: 15.639,
          title: "St. Pölten: Die Landeshauptstadt",
          text: "St. Pölten ist seit 1986 die Landeshauptstadt von Niederösterreich und damit die jüngste Landeshauptstadt Österreichs. Im Regierungsviertel an der Traisen arbeiten Landesregierung und Landtag.",
          image: "assets/images/stadt.svg", credit: "Platzhalter-Illustration",
          task: { question: "In welcher Stadt hatte die niederösterreichische Landesregierung vorher ihren Sitz?", answer: "In Wien." }
        },
        {
          category: "kultur", icon: "frage", name: "Stift Melk", lat: 48.2142, lng: 15.3298,
          title: "Stift Melk: Barock über der Donau",
          text: "Das Benediktinerstift Melk thront auf einem Felsen über der Donau. Seine barocke Gestalt erhielt es im 18. Jahrhundert. Es gilt als Tor zur Wachau.",
          image: "assets/images/burg.svg", credit: "Platzhalter-Illustration",
          task: { question: "Warum wurden Klöster und Burgen oft auf Felsen über Flüssen gebaut?", answer: "Sie waren gut zu verteidigen, und man konnte den Verkehr auf dem Fluss überblicken." }
        },
        {
          category: "kultur", icon: "frage", name: "Carnuntum", lat: 48.1149, lng: 16.8589,
          title: "Carnuntum: Die Römerstadt an der Donau",
          text: "Vor fast 2000 Jahren lag hier Carnuntum, eine der wichtigsten Römerstädte an der Donaugrenze. Im Archäologischen Park wurden römische Wohnhäuser und eine Therme nachgebaut.",
          image: "assets/images/burg.svg", credit: "Platzhalter-Illustration",
          task: { question: "Welcher Fluss bildete in Österreich die Grenze des Römischen Reiches?", answer: "Die Donau. Entlang des Flusses verlief der Limes." }
        },
        {
          category: "kultur", icon: "tipp", name: "Burg Kreuzenstein", lat: 48.3829, lng: 16.3161,
          title: "Burg Kreuzenstein: Mittelalter aus dem 19. Jahrhundert",
          text: "Die Burg sieht aus wie aus dem Mittelalter, wurde aber im 19. Jahrhundert auf den Resten einer alten Burg neu errichtet. Sie dient oft als Filmkulisse.",
          image: "assets/images/burg.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "kultur", icon: "info", name: "Semmering", lat: 47.6427, lng: 15.8215,
          title: "Semmeringbahn: Mit dem Zug über den Pass",
          text: "Die Semmeringbahn wurde 1854 eröffnet und gilt als erste Gebirgsbahn Europas. Viadukte und Tunnel führen über den Semmering in die Steiermark. Seit 1998 ist sie UNESCO-Welterbe.",
          image: "assets/images/berge.svg", credit: "Platzhalter-Illustration"
        },
        // --- Wirtschaft -----------------------------------------------------
        {
          category: "wirtschaft", icon: "info", name: "Poysdorf", lat: 48.6718, lng: 16.6212,
          title: "Weinviertel: Das größte Weinbaugebiet",
          text: "Das Weinviertel ist das größte Weinbaugebiet Österreichs. Rund um Poysdorf wächst vor allem Grüner Veltliner. Typisch sind Kellergassen mit Weinkellern, die in den Löss gegraben wurden.",
          image: "assets/images/felder.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "wirtschaft", icon: "frage", name: "Marchfeld", lat: 48.2595, lng: 16.7519,
          title: "Marchfeld: Der Gemüsegarten Österreichs",
          text: "Das Marchfeld ist eine weite, flache Ebene mit fruchtbaren Böden. Hier wachsen Spargel, Zwiebeln, Karotten und Erdäpfel.",
          image: "assets/images/felder.svg", credit: "Platzhalter-Illustration",
          task: { question: "Warum müssen die Felder im Marchfeld oft bewässert werden?", answer: "Es fällt wenig Regen und die Sommer sind heiß und trocken (pannonisches Klima)." }
        },
        {
          category: "wirtschaft", icon: "tipp", name: "Matzen", lat: 48.4155, lng: 16.6781,
          title: "Erdöl aus dem Weinviertel",
          text: "Im Weinviertel werden seit Jahrzehnten Erdöl und Erdgas gefördert. Das Ölfeld Matzen zählt zu den größten Mitteleuropas. Typisch sind Pumpen, die wie nickende Pferdeköpfe aussehen.",
          image: "assets/images/salz.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "wirtschaft", icon: "frage", name: "Schwechat", lat: 48.1288, lng: 16.5072,
          title: "Flughafen Wien – in Niederösterreich",
          text: "Der größte Flughafen Österreichs heißt Flughafen Wien, liegt aber in Niederösterreich: in Schwechat, östlich der Bundeshauptstadt.",
          image: "assets/images/stadt.svg", credit: "Platzhalter-Illustration",
          task: { question: "Warum liegen große Flughäfen oft außerhalb der Städte?", answer: "Sie brauchen viel Platz, und der Lärm soll möglichst wenige Menschen stören." }
        }
      ]
    },

    // ------------------------------------------------------------------ Oberösterreich
    {
      id: "ooe",
      name: "Oberösterreich",
      description: "Physisch, politisch, stumme Karte, online",
      sheets: [
        {
          id: "physisch",
          label: "Physische Karte",
          type: "vector",
          data: "oberoesterreich",
          layers: ["nachbarn", "seen", "fluesse", "land", "gipfel", "landschaften", "orte", "nachbarnamen"],
          grid: { cols: 8, rows: 6 }
        },
        {
          id: "politisch",
          label: "Politische Karte",
          type: "vector",
          data: "oberoesterreich",
          background: false,
          districtFill: true,
          thumb: "assets/maps/oberoesterreich-thumb-politisch.svg",
          layers: ["nachbarn", "seen", "bezirke", "fluesse", "land", "orte", "nachbarnamen"],
          grid: { cols: 8, rows: 6 },
          quiz: { pins: false, layers: ["orte"], minRank: 2, prompt: "Wo liegt der Bezirkshauptort {name}?" }
        },
        {
          id: "stumm",
          label: "Stumme Karte",
          type: "vector",
          data: "oberoesterreich",
          blank: true,
          pins: false,
          thumb: "assets/maps/oberoesterreich-thumb-stumm.svg",
          layers: ["nachbarn", "seen", "bezirke", "fluesse", "land", "gipfel", "landschaften", "orte"],
          hiddenLayers: ["bezirke"],
          grid: { cols: 8, rows: 6 },
          quiz: { pins: false, layers: ["orte", "gipfel"], minRank: 2 },
          exercise: {
            sets: [
              { label: "Städte", layer: "orte", minRank: 2 },
              { label: "Weitere Orte", layer: "orte" },
              { label: "Flüsse", layer: "fluesse" },
              { label: "Seen", layer: "seen" },
              { label: "Berge", layer: "gipfel" },
              { label: "Viertel und Landschaften", layer: "landschaften" },
              { label: "Bezirke", layer: "bezirke" }
            ]
          }
        },
        {
          id: "karte",
          label: "Basiskarte (online)",
          type: "tiles",
          thumb: "assets/maps/thumb-online-karte.svg",
          url: "https://mapsneu.wien.gv.at/basemap/geolandbasemap/normal/google3857/{z}/{y}/{x}.png",
          attribution: 'Grundkarte: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)',
          fallbackUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          fallbackAttribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
          center: [48.12, 13.95], zoom: 8, minZoom: 7, maxZoom: 16,
          bounds: [[47.4611, 12.7492], [48.7726, 14.9922]],
          grid: { cols: 8, rows: 6 },
          legend: [{ type: "note", label: "Kartengrundlage: basemap.at – Verwaltungsgrundkarte von Österreich." }]
        },
        {
          id: "orthofoto",
          label: "Luftbild (online)",
          type: "tiles",
          thumb: "assets/maps/thumb-online-orthofoto.svg",
          url: "https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg",
          attribution: 'Orthofoto: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)',
          center: [48.12, 13.95], zoom: 8, minZoom: 7, maxZoom: 18,
          bounds: [[47.4611, 12.7492], [48.7726, 14.9922]],
          grid: { cols: 8, rows: 6 },
          legend: [{ type: "note", label: "Luftbild (Orthofoto) mit 30 cm Bodenauflösung: basemap.at." }]
        }
      ],
      pins: [
        {
          category: "kultur", icon: "info", name: "Linz", lat: 48.3059, lng: 14.2862,
          title: "Linz: Landeshauptstadt an der Donau",
          text: "Linz ist die Landeshauptstadt von Oberösterreich und liegt direkt an der Donau. Die Stadt ist ein wichtiger Standort für Industrie, Technik und Kultur.",
          image: "assets/images/stadt.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "natur", icon: "frage", name: "Schlögener Schlinge", lat: 48.4239, lng: 13.8697,
          title: "Schlögener Schlinge: Die Donau macht kehrt",
          text: "Hier muss die Donau um einen harten Granitrücken herumfließen und ändert dabei fast vollständig ihre Richtung.",
          image: "assets/images/fluss.svg", credit: "Platzhalter-Illustration",
          task: { question: "Warum fließt die Donau hier nicht einfach geradeaus?", answer: "Das harte Gestein (Granit) ist schwer abzutragen – der Fluss weicht aus." }
        },
        {
          category: "natur", icon: "tipp", name: "Traunsee", lat: 47.87, lng: 13.80,
          title: "Traunsee: Tief, tiefer, am tiefsten",
          text: "Der Traunsee ist mit rund 191 m der tiefste See Österreichs. Am Ufer liegen Gmunden und Ebensee, darüber erhebt sich der Traunstein.",
          image: "assets/images/see.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "natur", icon: "info", name: "Dachstein", lat: 47.4753, lng: 13.6064,
          title: "Hoher Dachstein: Der höchste Berg Oberösterreichs",
          text: "Der Hohe Dachstein ist 2995 m hoch. Auf seiner Nordseite liegen Gletscher, die durch die Erwärmung des Klimas immer kleiner werden.",
          image: "assets/images/berge.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "wirtschaft", icon: "frage", name: "Hallstatt", lat: 47.5622, lng: 13.6493,
          title: "Hallstatt: Salz seit Jahrtausenden",
          text: "Im Salzberg über Hallstatt wird seit Jahrtausenden Salz abgebaut. Die Region Hallstatt-Dachstein/Salzkammergut ist UNESCO-Welterbe.",
          image: "assets/images/salz.svg", credit: "Platzhalter-Illustration",
          task: { question: "Wofür brauchte man Salz früher besonders dringend?", answer: "Zum Haltbarmachen von Lebensmitteln (z. B. Fleisch und Fisch)." }
        },
        {
          category: "kultur", icon: "tipp", name: "Steyr", lat: 48.0427, lng: 14.4213,
          title: "Steyr: Stadt an zwei Flüssen",
          text: "Die Altstadt von Steyr liegt dort, wo die Steyr in die Enns mündet. Die Wasserkraft der Flüsse war früher wichtig für Schmieden und Eisenverarbeitung.",
          image: "assets/images/stadt.svg", credit: "Platzhalter-Illustration"
        }
      ]
    },

    // ------------------------------------------------------------------ Salzburg
    {
      id: "salzburg",
      name: "Salzburg",
      description: "Physisch, politisch, stumme Karte",
      sheets: [
        {
          id: "physisch",
          label: "Physische Karte",
          type: "vector",
          data: "salzburg",
          layers: ["nachbarn", "seen", "fluesse", "land", "gipfel", "landschaften", "orte", "nachbarnamen"],
          grid: { cols: 8, rows: 6 }
        },
        {
          id: "politisch",
          label: "Politische Karte",
          type: "vector",
          data: "salzburg",
          background: false,
          districtFill: true,
          thumb: "assets/maps/salzburg-thumb-politisch.svg",
          layers: ["nachbarn", "seen", "bezirke", "fluesse", "land", "orte", "nachbarnamen"],
          grid: { cols: 8, rows: 6 },
          quiz: { pins: false, layers: ["orte"], minRank: 1, prompt: "Wo liegt {name}?" }
        },
        {
          id: "stumm",
          label: "Stumme Karte",
          type: "vector",
          data: "salzburg",
          blank: true,
          pins: false,
          thumb: "assets/maps/salzburg-thumb-stumm.svg",
          layers: ["nachbarn", "seen", "bezirke", "fluesse", "land", "gipfel", "landschaften", "orte"],
          hiddenLayers: ["bezirke"],
          grid: { cols: 8, rows: 6 },
          quiz: { pins: false, layers: ["orte", "gipfel"] },
          exercise: {
            sets: [
              { label: "Städte", layer: "orte", minRank: 2 },
              { label: "Weitere Orte", layer: "orte" },
              { label: "Flüsse", layer: "fluesse" },
              { label: "Seen", layer: "seen" },
              { label: "Berge", layer: "gipfel" },
              { label: "Gaue und Landschaften", layer: "landschaften" },
              { label: "Bezirke", layer: "bezirke" }
            ]
          }
        },
        {
          id: "basiskarte",
          label: "Basiskarte (online)",
          type: "tiles",
          thumb: "assets/maps/thumb-online-karte.svg",
          url: "https://mapsneu.wien.gv.at/basemap/geolandbasemap/normal/google3857/{z}/{y}/{x}.png",
          attribution: 'Grundkarte: <a href="https://basemap.at" target="_blank" rel="noopener">basemap.at</a> (CC BY 4.0)',
          fallbackUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          fallbackAttribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
          center: [47.49, 13.03], zoom: 8, minZoom: 7, maxZoom: 16,
          bounds: [[46.9446, 12.0733], [48.0381, 13.9901]],
          grid: { cols: 8, rows: 6 },
          legend: [{ type: "note", label: "Kartengrundlage: basemap.at – Verwaltungsgrundkarte von Österreich." }]
        }
      ],
      pins: [
        {
          category: "kultur", icon: "info", name: "Salzburg", lat: 47.7995, lng: 13.0455,
          title: "Salzburg: Altstadt und Festung",
          text: "Die Altstadt von Salzburg mit Dom, Getreidegasse und der Festung Hohensalzburg ist seit 1996 UNESCO-Welterbe. 1756 wurde hier Wolfgang Amadeus Mozart geboren.",
          image: "assets/images/burg.svg", credit: "Platzhalter-Illustration",
          task: { question: "Welcher berühmte Komponist wurde in Salzburg geboren?", answer: "Wolfgang Amadeus Mozart (1756)." }
        },
        {
          category: "wirtschaft", icon: "frage", name: "Hallein", lat: 47.664, lng: 13.084,
          title: "Salzbergwerk Dürrnberg: Salz für Salzburg",
          text: "Am Dürrnberg bei Hallein wurde schon in der Keltenzeit Salz abgebaut. Über die Salzach wurde das Salz weit ins Land verschifft und machte die Stadt Salzburg reich.",
          image: "assets/images/salz.svg", credit: "Platzhalter-Illustration",
          task: { question: "Woher hat Salzburg vermutlich seinen Namen?", answer: "Vom Salz, das in der Umgebung gewonnen und auf der Salzach transportiert wurde." }
        },
        {
          category: "natur", icon: "tipp", name: "Krimml", lat: 47.208, lng: 12.172,
          title: "Krimmler Wasserfälle: Österreichs höchste Wasserfälle",
          text: "Mit rund 380 m Fallhöhe in drei Stufen sind die Krimmler Wasserfälle die höchsten Wasserfälle Österreichs. Sie liegen im Nationalpark Hohe Tauern.",
          image: "assets/images/fluss.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "natur", icon: "frage", name: "Werfen", lat: 47.503, lng: 13.190,
          title: "Eisriesenwelt: Eis im Berg",
          text: "Die Eisriesenwelt im Tennengebirge oberhalb von Werfen gilt als größte Eishöhle der Welt. Im vorderen Teil der Höhle liegt das ganze Jahr über Eis.",
          image: "assets/images/berge.svg", credit: "Platzhalter-Illustration",
          task: { question: "Warum schmilzt das Eis in der Höhle auch im Sommer nicht?", answer: "Im Winter strömt kalte Luft in die Höhle und kühlt sie aus. Im Sommer bleibt die schwere kalte Luft in der Höhle liegen." }
        },
        {
          category: "kultur", icon: "info", name: "Hochtor", lat: 47.083, lng: 12.842,
          title: "Großglockner-Hochalpenstraße",
          text: "Die Großglockner-Hochalpenstraße wurde 1935 eröffnet. Sie verbindet Salzburg mit Kärnten und erreicht am Hochtor 2504 m Seehöhe.",
          image: "assets/images/berge.svg", credit: "Platzhalter-Illustration"
        },
        {
          category: "natur", icon: "info", name: "Hohe Tauern", lat: 47.14, lng: 12.60,
          title: "Nationalpark Hohe Tauern",
          text: "Der Nationalpark Hohe Tauern ist der größte Nationalpark der Alpen. Er liegt in Salzburg, Kärnten und Tirol und schützt Gletscher, Almen und Tiere wie Steinbock und Bartgeier.",
          image: "assets/images/wald.svg", credit: "Platzhalter-Illustration",
          quizQuestion: "Wo liegt der Nationalpark {name}?"
        }
      ]
    }
  ]
};
