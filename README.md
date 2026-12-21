# QMS Prozesslandkarte (SPFx)

Qualitäts- und Informationssicherheits-Managementsystem für SharePoint Online (ISO 9001, ISO/IEC 27001:2022).
Die Prozesslandkarte entsteht automatisch aus den Stammdaten (Listen und Managed Metadata), Prozessdiagramme werden
aus BPMN-SVG-Dateien dargestellt. Dazu kommen Freigabe-Workflow (Vier-Augen-Prinzip), Wiedervorlage,
Lesebestätigungen und die ISMS-Register. Alle Webparts lesen direkt über die Listen-REST-API – **kein Suchindex**,
Änderungen sind sofort sichtbar.

| | |
|---|---|
| ![Prozesslandkarte](docs/images/prozesslandkarte.png) | ![BPMN-Diagramm mit verlinkten Sub-Prozessen](docs/images/bpmn-diagramm.png) |
| **Prozesslandkarte** – automatisch aus den Stammdaten | **BPMN-Diagramm** – Aktivitäten verlinken auf Sub-Prozesse |
| ![ISMS-Register mit Risikomatrix](docs/images/isms-register.png) | ![QMS Cockpit](docs/images/cockpit.png) |
| **ISMS-Register** – Risikomatrix brutto/netto, SoA, Audits | **Cockpit** – Kennzahlen, Fälligkeiten, offene Freigaben |
| ![Meine Aufgaben](docs/images/meine-aufgaben.png) | ![Dunkelmodus](docs/images/dunkelmodus.png) |
| **Meine Aufgaben** – Freigaben, Lesebestätigungen, Termine | **Dunkelmodus** – passt sich dem Theme der Site an |
| ![Turtle-Diagramm des Prozesses](docs/images/turtle.png) | ![Normabdeckung ISO 9001](docs/images/berichte.png) |
| **Prozessmodell** – Turtle, SIPOC, Kennzahlen mit Soll-Ist | **Berichte** – Normabdeckung, Management-Review, Audit, RACI |

<sub>Screenshots mit Demodaten einer fiktiven Musterfirma.</sub>


| | |
|---|---|
| SPFx | 1.24.1 (Heft-Build) |
| Node | 22 LTS (`>=22.14 <23`) |
| Abhängigkeiten | React 18, PnPjs 4.23 |
| API-Berechtigungen | Microsoft Graph `Mail.Send` (delegiert, optional – für Benachrichtigungen) |

## Webparts (Gruppe «QMS» in der Toolbox)

| Webpart | Zweck |
|---|---|
| **QMS Prozesslandkarte** | Bänder je Prozesskategorie (Führung / Kern als Wertschöpfungskette / Unterstützung), Prozessgruppen als Chevrons, Detailbereich mit Prozessen, Suche, Kundenrahmen. `?group=<ID>` wählt eine Gruppe vor. |
| **QMS Prozess-Informationen** | Kopf der Prozessseite: Status, Version, Brotkrumen, Eigner, Rolle inkl. Rolleninhaber, Gültigkeit, Überprüfung (überfällig-Hinweis), Normbezug, Prozessmodell als Input/Output, **Turtle** (Womit? Mit wem? Wie? Wie viel?) oder **SIPOC**, Kennzahlen mit Soll-Ist, Chancen und Risiken des Prozesses. «Bearbeiten» öffnet das QMS-Formular. |
| **QMS Prozessdiagramm (BPMN)** | Lädt das SVG des Prozesses, entfernt aktive Inhalte, Zoom/Verschieben/Vollbild/Tastatur. Aktivitäten, deren Beschriftung einem Prozess entspricht, werden **automatisch klickbar** (auch mehrzeilig, z. B. «Kreditkarten- / buchungen erfassen»). Mehrere Diagramme → Tabs. |
| **QMS Sub-Prozesse** | Unterprozesse über «Übergeordneter Prozess», nummeriert nach Reihenfolge. |
| **QMS Prozessdokumente** | Dokumente des Prozesses (Office, PDF, Markdown u. a.), gruppiert nach Dokumenttyp, mit Freigabestatus, Ausgecheckt-Hinweis, überfälliger Prüfung, Lesebestätigung und Freigabe-Workflow je Dokument. |
| **QMS Cockpit** | Kennzahlen (überfällig, offene Freigaben und Massnahmen, Umsetzung SoA, hohe Risiken, Vorfälle, Lesebestätigungsquote, nächstes Audit), fällige Termine und offene Freigaben. |
| **QMS Meine Aufgaben** | Persönlich: Freigaben entscheiden, Pflichtdokumente bestätigen, fällige Termine, eigene Anträge zurückziehen. |
| **QMS Register** | ISMS-Register mit Reitern oder fest auf ein Register: Erfassen und Bearbeiten im QMS-Formular (Dialog, Personensuche, Skala 1–5 mit Live-Risikowert), Suche, Statusfilter, Sortierung, CSV-Export, Risikomatrix 5×5 (Brutto/Netto), SoA-Umsetzungsgrad je Thema, Lesebestätigungs-Report. `?register=risks&filter=overdue` wählt vor. |
| **QMS Berichte** | Normabdeckung ISO 9001 / ISO 27001 je Kapitel (Nachweise aus Normbezug und Registern), Management-Review-Bericht nach Kap. 9.3 mit Platzhaltern für manuelle Teile, Auditbericht je Audit mit verknüpften Massnahmen, RACI-Matrix. Alles druckbar bzw. als PDF speicherbar. `?report=review` wählt vor. |
| **QMS Einrichtung** | Prüft und erstellt Listen, Spalten, Term Set, SoA-Grunddaten, Seiten und Navigation (idempotent), Farbschema, Demodaten, Erinnerungen. |

Alle Webparts nutzen dasselbe Design-System (`src/common/ui`): Farben aus dem Site-Theme, gleiche Karten, Chips,
Buttons, Leer-/Lade-/Fehlerzustände und Icons.

Der Prozess wird auf der Prozessseite über `?pid=` bestimmt – Element-ID **oder** Prozess-ID
(z. B. `Prozess.aspx?pid=AUFTRAG`).

## Farbschema (Theming)

Standardmässig übernehmen alle QMS-Webparts die Farben des SharePoint-Site-Themes. Im Webpart
**QMS Einrichtung → 4 · Farbschema** lässt sich pro Site ein eigenes Farbschema festlegen:

- Hauptfarbe, dunkle Grundfarbe und Akzent – alle weiteren Töne (Hover, helle Flächen, Linien, Textfarben)
  werden automatisch abgeleitet und können bei Bedarf einzeln überschrieben werden
- Schrift (`font-family`) und optional ein Schrift-Stylesheet (https oder Site-Pfad, z. B. selbst gehostet in SiteAssets)
- neutrale Vorlagen, Live-Vorschau, Kontrollprüfung nach WCAG, JSON-Import/-Export

Gespeichert wird das Schema als `SiteAssets/qms-theme.json` der QMS-Site; alle Webparts lesen dieselbe Datei
(auch solche auf anderen Sites, die per «QMS-Site» auf diese Site zeigen). Kundenspezifische Farben liegen
damit nur auf der jeweiligen Site, nie im Code. Der Akzent wird nur auf der dunklen Grundfarbe eingesetzt
(Auswahl in der Landkarte, aktive Tabs, Input/Output-Leiste).

```json
{
  "name": "Beispiel",
  "colors": { "primary": "#1f6fb2", "ink": "#142338", "accent": "#f5b83d" },
  "fontFamily": "'Segoe UI', Arial, sans-serif"
}
```

Optionale Farbschlüssel: `primaryStrong`, `primarySoft`, `primaryFaint`, `text`, `muted`, `surface`, `surfaceAlt`,
`border`, `onPrimary`, `onInk`.

### Dunkelmodus

`"mode"` steuert die Darstellung: `auto` (Standard – dunkel, wenn die Site oder der Seitenabschnitt ein dunkles Theme hat),
`light` oder `dark`. Im Dunkelmodus werden Flächen aus der dunklen Grundfarbe (`ink`) abgeleitet, die Hauptfarbe wird
automatisch so weit aufgehellt, dass sie auf der Fläche lesbar ist (WCAG AA), und der Akzent kennzeichnet die Auswahl
(aktive Reiter, gewählte Prozessgruppe). Status- und Risikofarben sind auf dunklen Grund abgestimmt.
Einzelne Werte lassen sich unter `darkColors` überschreiben, z. B. eine eigene Hauptfarbe für dunkel:

```json
{ "mode": "auto", "colors": { "primary": "#1f6fb2", "ink": "#142338", "accent": "#f5b83d" },
  "darkColors": { "primary": "#8fbfe8" } }
```

Ohne eigenes Farbschema folgen die Webparts dem Site-Theme, ebenfalls hell oder dunkel.

### Ohne Kartenrahmen

Jedes Webpart hat im Eigenschaftenbereich den Schalter **Ohne Kartenrahmen**: Der Inhalt sitzt dann direkt auf dem
Seitenabschnitt, ohne eigene Karte – sinnvoll für Seiten mit nur einem QMS-Webpart (Cockpit, Register).

## Freigabe-Workflow, Versionen und Wiedervorlage

- **Freigabe (Vier-Augen-Prinzip):** Prozesse (Webpart «Prozess-Informationen») und Dokumente («Prozessdokumente»)
  werden zur Freigabe eingereicht. Genehmigen dürfen die Inhaber der zugeordneten Rolle, nie die antragstellende
  Person selbst. Ablehnen verlangt einen Kommentar. Jeder Schritt steht in der Liste **QMS Freigaben**
  (Freigabeprotokoll, auch als Register sichtbar).
- **Dokumente:** Einreichen veröffentlicht die Nebenversion zur Genehmigung (Inhaltsgenehmigung), Genehmigen macht
  daraus die Hauptversion und setzt das nächste Prüfdatum (Intervall in Monaten, Standard 12). Wer genehmigt, braucht
  das Recht «Elemente genehmigen» (Gruppe «Genehmigende» o. ä.).
- **Prozesse:** Status «In Prüfung» → «Freigegeben» bzw. zurück auf «Entwurf»; «Freigegeben durch/am» und die nächste
  Überprüfung werden gesetzt. Die Liste ist versioniert, frühere Stände bleiben nachvollziehbar.
- **Check-in/Check-out:** nicht erzwungen (verträgt sich schlecht mit Co-Authoring in Office). Ausgecheckte Dokumente
  werden markiert und können nicht eingereicht werden. Nachvollziehbarkeit kommt aus Haupt-/Nebenversionen und
  Inhaltsgenehmigung – Leser sehen nur freigegebene Hauptversionen.
- **Wiedervorlage:** Prozesse, Dokumente und Register haben Prüf- bzw. Fälligkeitsdaten. Cockpit und «Meine Aufgaben»
  zeigen Überfälliges und bald Fälliges. Mails versendet **QMS Einrichtung → Erinnerungen jetzt senden** (im Namen
  der angemeldeten Person) oder täglich automatisch `scripts/Send-QmsReminders.ps1`.
- **Vorschau:** Ein Klick auf ein Dokument öffnet es in einer Lightbox über der Seite – Office, PDF und Markdown im
  Viewer von SharePoint, Bilder und SVG direkt, CSV als Tabelle, Text als Text. Pflichtdokumente lassen sich dort direkt
  als gelesen bestätigen. Strg/Cmd+Klick oder das Symbol «Öffnen» öffnet weiterhin einen neuen Tab.
- **Markdown:** .md-Dateien (und .txt) öffnen im Viewer von SharePoint Online, dort lassen sie sich auch bearbeiten.
  Freigabe, Versionen und Lesebestätigung funktionieren wie bei Office-Dateien.
- **Lesebestätigung:** Dokumente mit «Lesebestätigung erforderlich» erscheinen bei allen Mitgliedern unter
  «Zu lesen». Die Bestätigung gilt pro Hauptversion; nach einer neuen Freigabe ist sie erneut fällig.
- **Zweistufige Freigabe (optional):** In «QMS Einrichtung → Freigabe und Dokumentenlenkung» umstellbar. Zuerst prüft
  der Prozesseigner bzw. die dokumentverantwortliche Person (Stufe «Prüfung»), danach geben die Rolleninhaber frei.
  Wer eingereicht oder geprüft hat, kann nicht freigeben. Beide Stufen stehen im Freigabeprotokoll.
- **Dokumentnummern:** werden beim Einreichen automatisch vergeben, Muster `{PID}-{TYP}-{NR}` (z. B. `AUFTRAG-AA-007`),
  einstellbar in der Einrichtung. Die Spalte «Dokumentnummer» steht auch in Word als Dokumenteigenschaft zur Verfügung.
- **Wasserzeichen:** Nicht freigegebene Fassungen erscheinen in der Vorschau mit «Entwurf», «In Prüfung» oder
  «Abgelehnt». «Link kopieren» liefert einen stabilen Link – Leser sehen dort immer die gültige Hauptversion.
- **Mails:** über Microsoft Graph `Mail.Send` im Namen der angemeldeten Person. Ist die Berechtigung nicht genehmigt,
  funktioniert der Workflow trotzdem, nur ohne Mail.

### Empfehlungen für Audits

Die Berechtigungen dafür richtet `scripts/Set-QmsPermissions.ps1` ein (Gruppe «QMS Genehmigende» aus den
Rolleninhabern, «Elemente genehmigen» nur für diese Gruppe, Freigabeprotokoll ohne Löschen, Lesebestätigungen nur
hinzufügen; vorher Export des Ist-Zustands als CSV):

```powershell
./scripts/Set-QmsPermissions.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> -Interactive -SyncRoleOwners -WhatIf
```

- Liste **QMS Freigaben** und **QMS Lesebestätigungen**: Mitglieder nur «Hinzufügen», nicht «Bearbeiten/Löschen»
  (eigene Berechtigungsstufe). Versionierung ist aktiv; manipulierbar bleibt clientseitig grundsätzlich alles, was
  Benutzer schreiben dürfen – Änderungen sind aber über den Versionsverlauf sichtbar.
- Aufbewahrungsrichtlinie (Microsoft Purview) auf die QMS-Site, damit Nachweise nicht endgültig gelöscht werden.
- Überwachungsprotokoll (Audit-Log) im Tenant aktiv lassen.

## ISMS-Register (ISO/IEC 27001)

| Liste | Inhalt |
|---|---|
| QMS Informationswerte | Werte, Typ, Klassifizierung, Schutzbedarf (Vertraulichkeit, Integrität, Verfügbarkeit), Eigentümer/in |
| QMS Risiken | Bedrohung, Wahrscheinlichkeit × Auswirkung (1–5), Behandlung, Massnahmen, Restrisiko, Prüfdatum |
| QMS Anwendbarkeit (SoA) | alle 93 Massnahmen aus Anhang A (vorbefüllt), anwendbar, Begründung, Umsetzung, Nachweis |
| QMS Massnahmen | Korrektur- und Verbesserungsmassnahmen aus Audit, Risiko, Vorfall, Review – mit Wirksamkeitsprüfung |
| QMS Audits | interne Audits, Lieferanten- und Zertifizierungsaudits, geprüfte Prozesse, Ergebnis |
| QMS Management-Reviews | Teilnehmende, Inputs, Beschlüsse |
| QMS Lieferanten | Leistung, Kritikalität, Datenzugriff, Zertifikate, Bewertung, Prüfdatum |
| QMS Sicherheitsvorfälle | Schweregrad, Kategorie, Datenschutzverletzung, Massnahmen, Lessons learned |
| QMS Rechtliche Anforderungen | Gesetze, Verträge, Normen mit Erfüllungsgrad und Prüfdatum |
| QMS Schulungen | Thema, Datum, Teilnehmende, Nachweis, nächste Durchführung |

Die Titel der Anhang-A-Massnahmen sind eigene Kurzbezeichnungen; verbindlich ist der Normtext.

## Datenmodell (wird vom Webpart «QMS Einrichtung» angelegt)

Interne Spaltennamen sind mit `Qms` präfixiert und haben fixe IDs – keine Kollision mit bestehenden Spalten.

- **Term Set** `QMS › Prozesskategorien`: Führungsprozesse, Kernprozesse, Unterstützungsprozesse.
  Term-Eigenschaften `QmsOrder` (Reihenfolge) und `QmsStyle` (`core` = Wertschöpfungskette).
  Alternativ Modus «Auswahlspalte» ohne Term Store.
- **QMS Rollen** (`Lists/QmsRollen`): Rolleninhaber, Beschreibung
- **QMS Prozessgruppen** (`Lists/QmsProzessgruppen`): Prozesskategorie (MMS), Reihenfolge, verantwortliche Rolle, Beschreibung
- **QMS Prozesse** (`Lists/QmsProzesse`): Prozess-ID, Beschreibung, Prozessgruppe, übergeordneter Prozess, Rolle,
  Prozesseigner, Reihenfolge, Status, Version, Gültig ab, nächste Überprüfung, Input, Output, Kennzahlen, Normbezug
- **QMS Prozessdokumente** (`QmsProzessdokumente`): Prozess, Dokumenttyp (Diagramm, Anleitung, …), Rolle,
  Verantwortlich, nächste Überprüfung, Intervall, Lesebestätigung erforderlich; Haupt-/Nebenversionen und
  Inhaltsgenehmigung aktiv. Prozess, Dokumenttyp und Rolle sind Pflichtfelder – ein Dokument ohne sie
  erscheint auf keiner Prozessseite. «Einrichten» setzt das auch bei bestehenden Installationen.
- **QMS Prozesse** zusätzlich: Ressourcen (Turtle), Lieferanten und Kunden (SIPOC), mitwirkende und zu informierende
  Rollen (RACI); **QMS Prozessdokumente** zusätzlich: Dokumentnummer, Normbezug
- **QMS Kennzahlen** (`Lists/QmsKennzahlen`): Prozess, Zielwert, Istwert, Einheit, Zielrichtung, Erhebung, Gemessen am,
  Verantwortlich. Status «Erreicht», «Knapp verfehlt» (≤ 10 %) oder «Verfehlt»; die nächste Messung erscheint als Termin.
- **QMS Risiken** zusätzlich: Art (Risiko/Chance) und Prozess – so zeigt jede Prozessseite ihre Chancen und Risiken
- **QMS Freigaben** (mit Stufe Prüfung/Freigabe), **QMS Lesebestätigungen** und die ISMS-Register; alle Listen versioniert
- **Einstellungen** in `SiteAssets/qms-settings.json` (Freigabestufen, Dokumentnummern, Wasserzeichen)
- **Einrichtungsstand** in `SiteAssets/qms-setup.json` (Paketversion, Datum, Person der letzten Einrichtung).
  «QMS Einrichtung» zeigt Paket- und Einrichtungsversion an und schlägt «Einrichtung aktualisieren» vor, sobald sie
  voneinander abweichen; im Bearbeitungsmodus zeigen das auch alle anderen QMS-Webparts. Fehlt nach einem Update eine
  Spalte, blenden die Register sie aus und weisen darauf hin, statt mit einem Fehler abzubrechen.

## Build & Deployment

```bash
nvm use 22
npm ci
npm run build            # erzeugt sharepoint/solution/qms-spfx.sppkg
```

```powershell
./scripts/Deploy-Qms.ps1 -TenantAdminUrl https://<tenant>-admin.sharepoint.com `
  -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> -Interactive -WhatIf
```

Danach auf der QMS-Site:

1. Seite anlegen, Webpart **QMS Einrichtung** einfügen.
2. **QMS einrichten** – für Managed Metadata braucht es Term-Store-Admin-Rechte, alternativ eine bestehende
   Term-Set-ID eintragen oder den Modus «Auswahlspalte» wählen.
3. Optional **Demodaten anlegen** (nur bei leerer Prozessgruppen-Liste), siehe unten.
4. **Seiten erstellen** – legt `Prozesslandkarte.aspx`, `Prozess.aspx`, `Cockpit.aspx` und `Register.aspx` an
   und ergänzt die Navigation.
5. Im SharePoint Admin Center → **API-Zugriff** die Anfrage für Microsoft Graph `Mail.Send` genehmigen
   (oder `Approve-PnPTenantServicePrincipalPermissionRequest`).

Bei einem Update von 1.x **QMS einrichten** erneut ausführen: neue Listen und Spalten werden ergänzt, bestehende
Daten bleiben.

### Tägliche Erinnerungen

```powershell
./scripts/Send-QmsReminders.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -ClientId <app-id> `
  -Tenant <tenant>.onmicrosoft.com -Thumbprint <thumbprint> -SenderMailbox qms@<domain> -HorizonDays 30 -WhatIf
```

App-Registrierung (Application): SharePoint `Sites.Selected` (Lesen auf der QMS-Site) und Graph `Mail.Send`,
am besten per Exchange-Zugriffsrichtlinie auf das Absenderpostfach beschränkt. Ohne `-WhatIf` täglich per
Azure Automation, Cron oder Aufgabenplanung ausführen.

## Microsoft Teams

- **Registerkarte im Kanal:** Alle Webparts unterstützen Teams-Registerkarten. Im App-Katalog die App auswählen und
  «Mit Teams synchronisieren», danach in Teams im Kanal «+» → «QMS …». In der Registerkarte die QMS-Site-URL setzen.
- **Persönliche App** mit Prozesslandkarte, Cockpit, Register und Berichten:

```powershell
./scripts/New-QmsTeamsApp.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/qms -OutputPath ./qms-teams.zip
```

  Das ZIP im Teams Admin Center unter «Teams-Apps → Apps verwalten → Hochladen» bereitstellen oder mit `-Publish`
  direkt über Microsoft Graph laden (`AppCatalog.ReadWrite.All`). Die Seiten laden über die SharePoint-Anmeldung
  für Teams, es braucht keine eigene App-Registrierung.

## Sprachen

Oberfläche, Spalten- und Auswahlbeschriftungen, Register, Berichte, Mails und Webpart-Titel gibt es in **Deutsch,
Englisch, Französisch und Italienisch**. Die Sprache folgt der Sprache der SharePoint-Seite. Gespeichert wird
immer der deutsche Wert (Auswahlwerte, Spaltennamen), damit Daten sprachunabhängig bleiben; eigene Inhalte
(Prozessnamen, Beschreibungen) werden nicht übersetzt. Das Protokoll der Einrichtung ist deutsch.

Übersetzungen pflegen: `i18n/en.json`, `i18n/fr.json`, `i18n/it.json` (deutscher Text → Übersetzung), danach
`npm run i18n` – das erzeugt die SPFx-Sprachdateien, die Wörterbücher und die Manifest-Titel. `node tools/i18n.mjs --check`
meldet fehlende Übersetzungen.

## Demodaten

Fiktive Musterfirma (Handel/Produktion), definiert in `src/common/demo/demoData.ts`:

- 8 Rollen – «Geschäftsleitung» und «Qualitätsmanager/in» mit dem ausführenden Benutzer als Rolleninhaber
- 15 Prozessgruppen in den drei Kategorien
- 36 Prozesse, davon 8 Sub-Prozesse, mit Status, Version, Normbezug, Input/Output, Kennzahlen;
  einige Überprüfungstermine bewusst überfällig, mehrere Prozesse mit dem ausführenden Benutzer als Eigner
- 5 BPMN-Diagramme (SVG, aus `bpmnBuilder.ts` erzeugt) mit klickbaren Sub-Prozessen:
  Kundenauftrag abwickeln, Reklamation bearbeiten, Interne Audits durchführen, Neue Mitarbeitende einführen, Offerte erstellen
- 25 Dokumente (PDF, CSV und Markdown) mit gemischtem Freigabestatus, vier davon mit Lesebestätigungspflicht
- Freigabeverlauf, zwei offene Freigaben zum Ausprobieren, eine Lesebestätigung
- 8 Kennzahlen mit Soll-Ist (erreicht, knapp verfehlt, verfehlt, ohne Messwert), 2 Chancen, Turtle/SIPOC- und
  RACI-Angaben für «Kundenauftrag abwickeln» und «Reklamation bearbeiten», Dokumentnummern und Normbezüge
- ISMS: 8 Informationswerte, 10 Risiken, 8 Massnahmen, 4 Audits, 2 Management-Reviews, 6 Lieferanten,
  4 Sicherheitsvorfälle, 6 rechtliche Anforderungen, 4 Schulungen; Umsetzungsstand für 67 SoA-Massnahmen
  (Termine relativ zum Anlagedatum, teils überfällig)

Die Demodaten werden **nur auf Knopfdruck** angelegt. Der Code dafür (Daten, BPMN- und PDF-Generator) liegt in einem
eigenen Chunk (`qms-demo`), der erst beim Klick nachgeladen wird – die Webparts für Leser laden ihn nie.
Alle angelegten Elemente werden in `SiteAssets/qms-demodaten.json` protokolliert. **Demodaten entfernen** verschiebt
genau diese Elemente in den Papierkorb und setzt die geänderten SoA-Einträge zurück; eigene Daten bleiben unberührt.

## BPMN-Diagramme

- Export aus draw.io, bpmn.io, Signavio, Visio o. ä. als **SVG**, in «QMS Prozessdokumente» hochladen,
  Prozess setzen, Dokumenttyp «Diagramm».
- Script-Elemente, Event-Handler und `javascript:`-Links werden vor der Anzeige entfernt.
- Sub-Prozess-Verknüpfung: Beschriftung der Aktivität = Titel oder Prozess-ID eines Prozesses.

## Lokale Entwicklung

```bash
npm start                # heft start, Workbench: https://<tenant>.sharepoint.com/_layouts/15/workbench.aspx
```

## Lizenz

Copyright (C) 2026 mozilla0 (https://github.com/mozilla0)

Dieses Projekt steht unter der **GNU Affero General Public License v3.0** (`AGPL-3.0-only`) – siehe [LICENSE](LICENSE).

Kurz zusammengefasst (verbindlich ist der Lizenztext): Du darfst die Lösung nutzen, verändern und weitergeben.
Wer eine veränderte Fassung weitergibt **oder Benutzerinnen und Benutzern über ein Netzwerk zur Verfügung stellt**
(z. B. als Lösung in einem SharePoint-Tenant für Dritte), muss den Quellcode dieser Fassung unter derselben Lizenz
zugänglich machen.

