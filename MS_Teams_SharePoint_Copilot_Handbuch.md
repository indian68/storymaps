# Microsoft 365: Umfassendes Handbuch zu MS Teams, SharePoint und Copilot

Dieses Dokument dient sowohl als **Einstiegshilfe für Anfänger** als auch als **detailliertes Nachschlagewerk für Fortgeschrittene und Experten**. Es behandelt die Kernfunktionen von Microsoft Teams, die tiefe Integration von SharePoint, die vielfältigen Suchmöglichkeiten in der M365-Welt sowie den Einsatz der künstlichen Intelligenz (Microsoft Copilot).

---

## Inhaltsverzeichnis

1. [Microsoft Teams: Grundlagen bis Expertenwissen](#1-microsoft-teams-grundlagen-bis-expertenwissen)
2. [Die Kombination: MS Teams und SharePoint](#2-die-kombination-ms-teams-und-sharepoint)
3. [Suchen und Finden: Suchfunktionen in M365](#3-suchen-und-finden-suchfunktionen-in-m365)
4. [Microsoft Copilot in Teams](#4-microsoft-copilot-in-teams)
5. [Weiterführende Links und Ressourcen](#5-weiterführende-links-und-ressourcen)

---

## 1. Microsoft Teams: Grundlagen bis Expertenwissen

Microsoft Teams ist der zentrale Knotenpunkt für die Zusammenarbeit in Microsoft 365. Es vereint Chats, Online-Besprechungen, Dateifreigaben und Geschäftsanwendungen in einem gemeinsamen Arbeitsbereich.

### 1.1 Navigation und Benutzeroberfläche (Grundlagen)

Die linke Navigationsleiste ist das Herzstück von Teams:

- **Aktivität:** Ein Feed aller wichtigen Benachrichtigungen (@Erwähnungen, Antworten, verpasste Anrufe).
- **Chat:** 1:1-Gespräche oder Gruppenchats. Ideal für schnelle, informelle Absprachen.
- **Teams:** Der Bereich für die strukturierte Zusammenarbeit in Kanälen (Channels).
- **Kalender:** Synchronisiert mit Outlook. Hier können Besprechungen geplant und gestartet werden.
- **Anrufe:** Eine vollwertige Telefonie-Lösung (falls im Unternehmen konfiguriert).
- **Dateien:** Schnellzugriff auf zuletzt verwendete M365-Dateien und den persönlichen OneDrive.

### 1.2 Strukturierung von Teams und Kanälen (Fortgeschritten)

- **Teams:** Stellen in der Regel Abteilungen (z. B. "Marketing"), Projekte (z. B. "Projekt X") oder Standorte dar.
- **Kanäle:** Unterteilen ein Team in spezifische Themenbereiche.
  - *Standardkanäle:* Für alle Teammitglieder sichtbar.
  - *Private Kanäle:* Nur für ausgewählte Mitglieder des Teams sichtbar (erstellen eine separate SharePoint-Website im Hintergrund).
  - *Freigegebene Kanäle (Shared Channels / B2B Direct Connect):* Erlauben die Zusammenarbeit mit Personen außerhalb des Teams oder sogar außerhalb der Organisation, ohne diese als Gast in das gesamte Team einladen zu müssen.

**Best Practice:** Erstellen Sie nicht für jede Kleinigkeit ein neues Team. Nutzen Sie stattdessen Kanäle innerhalb bestehender Teams, um die Übersichtlichkeit zu wahren.

### 1.3 Apps und Registerkarten (Expertenwissen)

Jeder Kanal besitzt standardmäßig die Registerkarten "Beiträge" und "Dateien".

- Über das **"+" Symbol** können Sie weitere Apps als Registerkarten anheften (z. B. Microsoft Planner für Aufgaben, OneNote für Besprechungsnotizen, Power BI für Dashboards).
- **Automatisierungen:** Mit *Power Automate* können Sie Workflows erstellen (z. B. "Sende eine Nachricht in diesen Kanal, wenn eine neue E-Mail mit einem bestimmten Betreff eingeht").

---

## 2. Die Kombination: MS Teams und SharePoint

Die größte Stärke von Microsoft 365 liegt im nahtlosen Zusammenspiel der Dienste. Teams ist im Wesentlichen das "Frontend" (die Benutzeroberfläche), während SharePoint im Hintergrund als leistungsstarkes "Backend" (die Dateispeicherung und -verwaltung) agiert.

### 2.1 Das grundlegende Zusammenspiel verstehen

**Wichtigste Regel:** Jedes Mal, wenn Sie ein neues Team in Microsoft Teams erstellen, wird im Hintergrund automatisch eine verbundene SharePoint-Teamwebsite erstellt.

- Der Reiter **"Dateien"** in einem Teams-Kanal ist physisch nichts anderes als ein **Ordner in der Standard-Dokumentenbibliothek** dieser SharePoint-Website.
- Alle Dokumente, die in Teams hochgeladen werden, liegen sicher versioniert in SharePoint.

### 2.2 SharePoint in Teams einbinden (Fortgeschritten)

Sie können nicht nur Dateien austauschen, sondern das volle Potenzial von SharePoint in Teams holen:

- **SharePoint-Seiten als Registerkarte:** Wenn Sie im Intranet (SharePoint) eine schöne News-Seite oder ein Dashboard gebaut haben, klicken Sie im Teams-Kanal auf `+` -> `SharePoint` -> `Seiten` und wählen die Seite aus. So müssen Nutzer Teams nicht verlassen, um Intranet-Artikel zu lesen.
- **SharePoint-Listen:** Hervorragend geeignet zur Verwaltung von strukturierten Daten (z. B. Inventar, Urlaubsanträge, Issue-Tracking). Sie können Listen über die App "Lists" direkt als Registerkarte in Teams anheften.

### 2.3 Dateisynchronisation mit dem Datei-Explorer (Expertenwissen)

Anstatt Dokumente immer im Browser oder in der Teams-App zu öffnen, können Sie SharePoint-Bibliotheken lokal synchronisieren:

1. Navigieren Sie in Teams zum Reiter "Dateien".
2. Klicken Sie auf "Synchronisieren" (oder "Verknüpfung zu OneDrive hinzufügen").
3. Die Dateien erscheinen nun direkt im Windows Datei-Explorer.
*(Hinweis: Dateien bleiben in der Cloud, durch "Files On-Demand" wird lokaler Speicherplatz gespart. Änderungen werden automatisch synchronisiert).*

---

## 3. Suchen und Finden: Suchfunktionen in M365

Die Suchfunktion in M365 ist stark kontextbezogen und durch den *Microsoft Graph* personalisiert.

### 3.1 Suchen in Microsoft Teams

Die Suchleiste befindet sich zentral am oberen Bildschirmrand.

- **Einfache Suche:** Begriff eingeben. Teams durchsucht Nachrichten, Personen und Dateien.
- **Tastenkombination:** `Strg + F` (oder `Cmd + F` beim Mac). Wenn Sie sich in einem Chat oder Kanal befinden, sucht `Strg + F` **nur** innerhalb dieses spezifischen Chats/Kanals.
- **Filter nutzen:** Nach der Suche (Enter drücken) können Sie rechts auf "Filter" klicken, um nach Absender ("Von"), Zeitraum ("Datum") oder Team/Kanal zu filtern.
- **Befehle (Slash-Commands):** Tippen Sie `/` in die Suchleiste, um Schnellaktionen auszuführen (z. B. `/verfügbar`, um den Status zu ändern, oder `/ungelesen`, um alle neuen Nachrichten zu sehen).
- **Platzhalter (Wildcards):** Verwenden Sie ein Sternchen `*`, wenn Sie nur Teile eines Wortes kennen (z. B. `Projekt*` findet Projekte, Projektplan, Projektmanagement).

### 3.2 Suchen in SharePoint (Microsoft Search)

- Wenn Sie in SharePoint suchen (Leiste ganz oben), ist die Suche intelligenter und umfassender.
- Sie durchsucht nicht nur Dateinamen, sondern mittels **Volltextsuche** auch den *Inhalt* von Dokumenten (Word, PDF, PowerPoint).
- SharePoint nutzt *Microsoft Search*, welches auch in Bing (sofern im Unternehmen aktiviert) integriert ist, sodass Sie M365-Daten direkt über den Browser finden können.

### 3.3 Suchen und Analysieren mit Microsoft Copilot

Mit der Einführung von Copilot für Microsoft 365 verändert sich das Suchen radikal – vom reinen "Suchen" hin zum "Fragen":

- Öffnen Sie die Copilot-App (M365 Chat) in Teams.
- Anstatt nach einem Dateinamen zu suchen, können Sie **natürlichsprachliche Prompts** verwenden.
- *Beispiele für Prompts:*
  - *"Fasse alle E-Mails und Teams-Chats zusammen, die ich diese Woche mit [Person X] zum Thema [Projekt Y] hatte."*
  - *"Finde das PDF-Dokument über die neuen Sicherheitsrichtlinien, das letzte Woche im Marketing-Kanal geteilt wurde, und nenne mir die drei wichtigsten Punkte daraus."*

---

## 4. Microsoft Copilot in Teams (Expertenwissen)

Microsoft Copilot ist ein KI-Assistent, der auf Large Language Models (LLMs) basiert und durch den Microsoft Graph strikt auf Ihre Unternehmensdaten und Berechtigungen beschränkt ist. (Voraussetzung: Entsprechende Copilot-Lizenz).

### 4.1 Copilot im Chat

- **Nachrichten zusammenfassen:** In einem sehr langen Chat können Sie Copilot bitten: "Fasse das bisher Besprochene zusammen."
- **Antworten entwerfen:** Copilot kann helfen, Antworten professionell umzuformulieren oder basierend auf Kontext eine Antwort zu generieren.

### 4.2 Copilot in Besprechungen (Meetings)

Dies ist eine der mächtigsten Funktionen.

- **Mit Transkription:** Wenn eine Teams-Besprechung aufgezeichnet/transkribiert wird, kann Copilot während und nach dem Meeting gefragt werden:
  - *"Welche Entscheidungen wurden bisher getroffen?"*
  - *"Welche Aufgaben wurden mir zugewiesen?"*
  - *"Wie war die Stimmung von [Person] bezüglich des Budgets?"*
- **OHNE Transkription (Sicherheits-Feature):** Administratoren und Organisatoren können Copilot so einstellen, dass es **nur während des Meetings** funktioniert, ohne ein dauerhaftes Transkript oder eine Aufzeichnung zu speichern. Das ist ideal für sehr vertrauliche (z.B. HR- oder Vorstands-) Besprechungen. Die KI generiert Notizen in Echtzeit, "vergisst" aber alles sofort, nachdem das Meeting beendet ist.

### 4.3 Best Practices für Copilot-Prompts

Ein guter Prompt besteht idealerweise aus 4 Elementen:

1. **Ziel/Aufgabe:** Was soll Copilot tun? (z.B. "Fasse zusammen", "Erstelle eine Liste")
2. **Kontext:** Warum brauchen Sie das? (z.B. "Für ein Meeting mit der Geschäftsführung")
3. **Quelle:** Worauf soll Copilot zugreifen? (z.B. "Basierend auf der Datei [Dateiname] und dem Chat mit [Name]")
4. **Format:** Wie soll das Ergebnis aussehen? (z.B. "Als Tabelle mit zwei Spalten")

---

## 5. Weiterführende Links und Ressourcen

Zur weiteren Vertiefung finden Sie hier eine Auswahl an qualifizierten, deutschsprachigen Ressourcen (offizielle Microsoft-Dokumentationen, PDFs und Fachartikel):

### Grundlagen & Handbücher (PDF / Web)

- [Teams-Schnellstarthandbuch (PDF von Microsoft)](https://download.microsoft.com/download/3/7/2/3727ebc5-7997-4202-8535-42b03bb32732/Teams-Schnellstarthandbuch.pdf) - Ideal für Anfänger zum Ausdrucken.
- [Übersicht über die Integration von Teams und SharePoint (Microsoft Learn)](https://learn.microsoft.com/de-de/sharepoint/teams-connected-sites) - Tiefe technische Einblicke in die Architektur.

### SharePoint und Teams verknüpfen

- [Erstellen eines Microsoft-Teams aus SharePoint (Microsoft Support)](https://support.microsoft.com/de-de/sharepoint/sites-pages/create-a-microsoft-team-from-sharepoint)
- [Synchronisieren von SharePoint- und Teams-Dateien mit Ihrem Computer (Microsoft Support)](https://support.microsoft.com/de-de/sharepoint/sync/sync-sharepoint-and-teams-files-with-your-computer)
- [SharePoint Ordner in Teams einbinden – Tutorial (Büro-Kaizen)](https://www.buero-kaizen.de/sharepoint-in-microsoft-teams-einbinden/) - Sehr gute Schritt-für-Schritt-Anleitung für die Praxis.

### Suchen in Teams

- [Suchen nach Nachrichten und mehr in Microsoft Teams (Microsoft Support)](https://support.microsoft.com/de-de/teams/chat/search-for-messages-and-more-in-microsoft-teams)
- [In Microsoft Teams suchen – so gehts (ITwelt.at)](https://itwelt.at/news/in-microsoft-teams-suchen-so-gehts/) - Tipps zu Tastenkombinationen und Befehlen.
- [YouTube-Video: Effektiv Suchen in Microsoft Teams](https://www.youtube.com/watch?v=GYFffxYrwec) - Visuelle Anleitung für schnelles Finden.

### Microsoft Copilot

- [Chatten mit Copilot in Teams (Microsoft Support)](https://support.microsoft.com/de-de/teams/free/chat-calling/chat-with-copilot-teams-free)
- [Verwenden von Copilot ohne Transkription in Besprechungen (Microsoft Support)](https://support.microsoft.com/de-de/teams/copilot/use-copilot-without-transcribing-or-recording-a-teams-meeting-or-call) - Essenziell für Datenschutz und Compliance.
