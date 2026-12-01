/*
 * ============================================================================
 *  KONFIGURATION – Interaktiver Atlas
 * ============================================================================
 *  In dieser Datei stehen ALLE Inhalte: Regionen, Kartenblätter, Legenden,
 *  Pins (Texte, Bilder, Aufgaben). Der Programmcode muss für neue Inhalte
 *  nicht verändert werden.
 *
 *  Koordinaten:
 *   - Bildkarten (type "image"): x / y in Pixeln des Kartenbildes,
 *     gemessen von links oben. Tipp: index.html?edit=1 öffnen und in die
 *     Karte klicken – die Koordinaten werden angezeigt und können kopiert werden.
 *   - Online-Karten (type "tiles"): lat / lng (Breite / Länge, WGS84).
 *
 *  Kartenblatt-Typen:
 *   - "image"   eigene Karte als Bild (PNG/JPG/SVG), zoombar, mit Pins, Raster,
 *               Zeichnen, Messen und Quiz
 *   - "tiles"   Online-Kachelkarte (z. B. basemap.at, OpenStreetMap)
 *   - "picture" statisches Bild mit Lupe (z. B. Stadtplanausschnitt)
 * ============================================================================
 */
window.ATLAS_CONFIG = {
  title: "Interaktiver Atlas",
  subtitle: "Digitales Kartenmaterial – Vorlage",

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

  regions: [
    // ------------------------------------------------------------------ Region 1
    {
      id: "musterland",
      name: "Musterland",
      description: "Eigene Karten (Beispiel)",
      sheets: [
        {
          id: "physisch",
          label: "Physische Karte",
          type: "image",
          src: "assets/maps/musterland-physisch.svg",
          thumb: "assets/maps/musterland-physisch.svg",
          width: 2000, height: 1400,
          metersPerPixel: 50,          // Maßstab -> Strecken- und Flächenmessung
          extraZoomLevels: 3,          // wie weit hineingezoomt werden darf
          grid: { cols: 8, rows: 6 },  // Planquadrate A–H / 1–6
          legend: [
            { type: "area", color: "#a8ce8c", label: "Tiefland (unter 400 m)" },
            { type: "area", color: "#e8e8ac", label: "Hügelland (400–800 m)" },
            { type: "area", color: "#deba80", label: "Bergland (800–1500 m)" },
            { type: "area", color: "#b0886e", label: "Hochgebirge (über 1500 m)" },
            { type: "line", color: "#3f7fb3", width: 4, label: "Fluss" },
            { type: "area", color: "#7fb6e0", label: "See" },
            { type: "road", label: "Hauptstraße" },
            { type: "rail", label: "Eisenbahn" },
            { type: "capital", label: "Landeshauptstadt" },
            { type: "town", label: "Bezirkshauptort" },
            { type: "peak", label: "Berggipfel mit Höhe" },
            { type: "border", label: "Landesgrenze" }
          ]
        },
        {
          id: "politisch",
          label: "Politische Karte",
          type: "image",
          src: "assets/maps/musterland-politisch.svg",
          thumb: "assets/maps/musterland-politisch.svg",
          width: 2000, height: 1400,
          metersPerPixel: 50,
          extraZoomLevels: 3,
          grid: { cols: 8, rows: 6 },
          legend: [
            { type: "area", color: "#f4c7c3", label: "Bezirk (farbig unterschieden)" },
            { type: "line", color: "#6b6f76", width: 3, dash: "6 3", label: "Bezirksgrenze" },
            { type: "border", label: "Landesgrenze" },
            { type: "capital", label: "Landeshauptstadt" },
            { type: "town", label: "Bezirkshauptort" },
            { type: "road", label: "Hauptstraße" },
            { type: "rail", label: "Eisenbahn" }
          ]
        },
        {
          id: "stadtplan",
          label: "Stadtplan Lindenburg",
          type: "picture",
          src: "assets/maps/lindenburg-stadtplan.svg",
          thumb: "assets/maps/lindenburg-stadtplan.svg",
          magnifier: 2.6   // Vergrößerung der Lupe
        }
      ],

      pins: [
        // --- Natur ---------------------------------------------------------
        {
          category: "natur", icon: "tipp", name: "Spiegelsee", x: 600, y: 985,
          title: "Spiegelsee: Ein Geschenk der Eiszeit",
          text: "Vor vielen tausend Jahren lag hier ein mächtiger Gletscher. Er hat ein tiefes Becken ausgeschürft, das sich nach der Eiszeit mit Schmelzwasser gefüllt hat. Bei Windstille spiegeln sich die Berge im Wasser – daher der Name.",
          image: "assets/images/see.svg", credit: "Illustration: Demo",
          task: { question: "Wie sind viele Seen am Rand der Alpen entstanden?", answer: "Gletscher der Eiszeit haben Becken ausgeschürft, die sich danach mit Wasser gefüllt haben." }
        },
        {
          category: "natur", icon: "frage", name: "Hoher Kamm", x: 820, y: 1215,
          title: "Hoher Kamm: Der höchste Gipfel",
          text: "Mit 2412 m ist der Hohe Kamm der höchste Berg im Musterland. Auf seinem Gipfel liegt fast das ganze Jahr Schnee. Vom Gipfelkreuz aus sieht man bei klarem Wetter bis nach Lindenburg.",
          image: "assets/images/berge.svg", credit: "Illustration: Demo",
          task: { question: "Um wie viele Meter ist der Hohe Kamm höher als die Waldhöhe (1032 m)?", answer: "2412 m − 1032 m = 1380 m" }
        },
        {
          category: "natur", icon: "info", name: "Nordwald", x: 1290, y: 235,
          title: "Nordwald: Grüne Lunge im Norden",
          text: "Der Nordwald ist ein großes Mischwaldgebiet auf einer alten Granit-Hochfläche. Hier leben Luchse, Rotwild und viele seltene Vogelarten. Der Wald speichert Wasser und schützt den Boden.",
          image: "assets/images/wald.svg", credit: "Illustration: Demo"
        },
        {
          category: "natur", icon: "frage", name: "Silber-Auen", x: 1660, y: 448,
          title: "Silber-Auen: Wenn der Fluss über die Ufer tritt",
          text: "In den Auen wird das Land bei Hochwasser regelmäßig überflutet. Das ist wichtig: Die Auen nehmen viel Wasser auf und schützen so die Orte flussabwärts.",
          image: "assets/images/fluss.svg", credit: "Illustration: Demo",
          task: { question: "Warum sind Auen beim Hochwasserschutz wichtig?", answer: "Sie nehmen wie ein Schwamm viel Wasser auf, sodass weniger Wasser auf einmal flussabwärts fließt." }
        },
        // --- Sehenswürdigkeiten -------------------------------------------
        {
          category: "kultur", icon: "info", name: "Lindenburg", x: 1050, y: 452,
          title: "Lindenburg: Die Landeshauptstadt",
          text: "Lindenburg liegt an der Silber und ist die größte Stadt des Landes. Die Altstadt mit dem Hauptplatz und der Alten Brücke ist über 800 Jahre alt.",
          image: "assets/images/stadt.svg", credit: "Illustration: Demo",
          link: { sheet: "stadtplan", label: "Zum Stadtplan" }
        },
        {
          category: "kultur", icon: "frage", name: "Burg Rabenstein", x: 1290, y: 1010,
          title: "Burg Rabenstein: Alte Mauern erzählen",
          text: "Die Burg wurde auf einem Felsen über dem Enztal gebaut. Von hier aus konnten die Burgherren den Handelsweg ins Gebirge überwachen – und Zoll verlangen.",
          image: "assets/images/burg.svg", credit: "Illustration: Demo",
          task: { question: "Warum wurden Burgen oft auf Felsen oder Hügeln gebaut?", answer: "Man hatte eine gute Aussicht, konnte Wege überwachen und die Burg war schwer anzugreifen." }
        },
        {
          category: "kultur", icon: "tipp", name: "Fischerdorf", x: 760, y: 470,
          title: "Fischerdorf: Die Holzbrücke",
          text: "Früher lebten die Menschen hier vom Fischfang in der Silber. Die überdachte Holzbrücke ist eine der ältesten im ganzen Land.",
          image: "assets/images/fluss.svg", credit: "Illustration: Demo"
        },
        // --- Wirtschaft -----------------------------------------------------
        {
          category: "wirtschaft", icon: "info", name: "Hochdorf", x: 1010, y: 1110,
          title: "Salzberg Hochdorf: Weißes Gold",
          text: "Schon vor langer Zeit wurde bei Hochdorf Salz abgebaut. Salz war so wertvoll, dass man es „weißes Gold“ nannte. Heute ist das Bergwerk ein Museum, das man mit einer Grubenbahn besuchen kann.",
          image: "assets/images/salz.svg", credit: "Illustration: Demo"
        },
        {
          category: "wirtschaft", icon: "frage", name: "Mühlfeld", x: 1490, y: 330,
          title: "Mühlfeld: Die Kornkammer",
          text: "Rund um Mühlfeld gibt es fruchtbare Böden. Hier werden Weizen, Gerste und Raps angebaut. Früher wurde das Korn in vielen Mühlen am Bach gemahlen.",
          image: "assets/images/felder.svg", credit: "Illustration: Demo",
          task: { question: "Welche Pflanzen werden rund um Mühlfeld angebaut?", answer: "Weizen, Gerste und Raps." }
        },
        {
          category: "wirtschaft", icon: "tipp", name: "Talheim", x: 1460, y: 735,
          title: "Talheim: Der Bahnknoten",
          text: "In Talheim treffen sich Straße und Eisenbahn. Viele Betriebe haben sich hier angesiedelt, weil Waren schnell transportiert werden können.",
          image: "assets/images/stadt.svg", credit: "Illustration: Demo"
        }
      ]
    },

    // ------------------------------------------------------------------ Region 2
    {
      id: "ooe-online",
      name: "Oberösterreich",
      description: "Online-Karte (basemap.at)",
      sheets: [
        {
          id: "karte",
          label: "Basiskarte",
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
          label: "Luftbild",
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
    }
  ]
};
