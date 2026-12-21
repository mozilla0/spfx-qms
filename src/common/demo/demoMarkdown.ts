/** Markdown-Demodokumente (zum Testen der Vorschau und des SharePoint-Markdown-Viewers). */

export const DEMO_MARKDOWN: Record<string, string> = {
  'Kurzanleitung Auftragserfassung': `# Kurzanleitung Auftragserfassung

> **Prozess:** Kundenauftrag abwickeln · **Rolle:** Sachbearbeiter/in Verkauf · **Gültig ab:** 01.01.2027

Diese Kurzanleitung beschreibt, wie ein eingehender Kundenauftrag im ERP erfasst und für die Bonitätsprüfung
freigegeben wird. Sie ergänzt die Prozessbeschreibung «Kundenauftrag abwickeln».

## Zweck und Geltungsbereich

- gilt für alle schriftlichen Bestellungen (E-Mail, Webshop, Brief)
- telefonische Bestellungen werden **vor** der Erfassung schriftlich bestätigt
- Aufträge über **CHF 50'000** gehen zusätzlich an die Geschäftsleitung

## Ablauf

1. **Bestellung prüfen** – Kunde, Artikel, Mengen und Liefertermin vollständig?
2. **Kunde im ERP suchen** – bei Neukunden zuerst Stammdaten anlegen (siehe unten).
3. **Auftrag erfassen** – Positionen übernehmen, Lieferadresse kontrollieren.
4. **Bonitätsprüfung auslösen** – Status auf «Zur Prüfung» setzen.
5. **Auftragsbestätigung versenden** – erst nach Freigabe durch Finanzen.

## Pflichtangaben

| Feld | Pflicht | Hinweis |
|---|:---:|---|
| Kundennummer | ✔ | bei Neukunden nach Anlage |
| Bestellreferenz des Kunden | ✔ | erscheint auf der Rechnung |
| Liefertermin | ✔ | Kalenderwoche genügt |
| Lieferadresse | ✔ | abweichend von Rechnungsadresse markieren |
| Ansprechperson | – | für Rückfragen |

## Neukunden

Neukunden werden erst angelegt, wenn **UID-Nummer** und **Rechnungsadresse** vorliegen.
Für Neukunden gilt bis zur ersten bezahlten Rechnung **Vorauszahlung**.

## Checkliste vor dem Abschluss

- [x] Bestellung als PDF im Auftrag abgelegt
- [x] Preise gegen gültige Preisliste geprüft
- [ ] Sonderkonditionen von der Verkaufsleitung bestätigt
- [ ] Bonitätsprüfung ausgelöst

## Informationssicherheit

- Bestellungen enthalten **Personendaten** – nicht an private E-Mail-Adressen weiterleiten.
- Vor dem Versand der Auftragsbestätigung den **Empfänger prüfen** (Massnahme aus dem Risiko «Fehlversand»).

## Mitgeltende Unterlagen

- Prozessbeschreibung Kundenauftrag
- Checkliste Versandbereitschaft
- Richtlinie Dokumentenlenkung

---

*Demodokument – automatisch erzeugt durch die QMS-Einrichtung. Version 1.0*
`
};
