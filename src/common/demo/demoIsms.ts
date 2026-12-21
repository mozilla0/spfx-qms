/**
 * ISMS-Demodaten der fiktiven Musterfirma. Termine sind relativ zu heute (Tage bzw. Monate),
 * damit überfällige und bald fällige Einträge immer sichtbar sind.
 * «me» = die Person, die die Demodaten anlegt.
 */

export interface IDemoAsset { title: string; type: string; classification: string; c: string; i: string; a: string; location: string; me?: boolean; }
export interface IDemoRisk {
  title: string; asset?: string; process?: string; threat: string; l: number; i: number; treatment: string; controls: string;
  rl?: number; ri?: number; status: string; reviewDays: number; me?: boolean; type?: 'Risiko' | 'Chance';
}
export interface IDemoKpi {
  title: string; process: string; target: number; actual?: number; unit: string; lower?: boolean; frequency: string; measuredDays?: number; me?: boolean; note?: string;
}
export interface IDemoAction { title: string; source: string; type: string; cause?: string; dueDays: number; status: string; process?: string; risk?: string; audit?: string; me?: boolean; }
export interface IDemoAudit { title: string; type: string; days: number; status: string; processes: string[]; scope: string; result?: string; me?: boolean; }
export interface IDemoSupplier { title: string; service: string; criticality: string; data: string; certs: string; rating: string; reviewDays: number; me?: boolean; }
export interface IDemoIncident { title: string; days: number; severity: string; category: string; breach: string; status: string; description: string; measures?: string; lessons?: string; me?: boolean; }
export interface IDemoLegal { title: string; source: string; type: string; requirement: string; status: string; reviewDays: number; me?: boolean; }
export interface IDemoTraining { title: string; topic: string; days: number; nextDays: number; evidence: string; }

export const DEMO_ASSETS: IDemoAsset[] = [
  { title: 'Kundenstammdaten (CRM)', type: 'Information', classification: 'Vertraulich', c: 'Hoch', i: 'Hoch', a: 'Mittel', location: 'CRM-System (SaaS)', me: true },
  { title: 'Finanzbuchhaltung', type: 'Information', classification: 'Vertraulich', c: 'Hoch', i: 'Hoch', a: 'Mittel', location: 'ERP-System' },
  { title: 'Personaldossiers', type: 'Information', classification: 'Streng vertraulich', c: 'Hoch', i: 'Hoch', a: 'Niedrig', location: 'HR-Ablage (SharePoint)' },
  { title: 'Konstruktionsdaten', type: 'Information', classification: 'Vertraulich', c: 'Hoch', i: 'Hoch', a: 'Hoch', location: 'PDM-Server' },
  { title: 'Microsoft 365 Tenant', type: 'Dienst', classification: 'Intern', c: 'Hoch', i: 'Hoch', a: 'Hoch', location: 'Microsoft Cloud', me: true },
  { title: 'Notebooks Mitarbeitende', type: 'Hardware', classification: 'Intern', c: 'Mittel', i: 'Mittel', a: 'Mittel', location: 'Verwaltet via Intune' },
  { title: 'Produktionssteuerung (MES)', type: 'Software', classification: 'Intern', c: 'Mittel', i: 'Hoch', a: 'Hoch', location: 'Serverraum Werk' },
  { title: 'Serverraum Hauptsitz', type: 'Standort', classification: 'Intern', c: 'Mittel', i: 'Mittel', a: 'Hoch', location: 'Untergeschoss' }
];

export const DEMO_RISKS: IDemoRisk[] = [
  { title: 'Phishing führt zu kompromittiertem Konto', asset: 'Microsoft 365 Tenant', threat: 'Gezielte Phishing-Mails, fehlende Sensibilisierung',
    l: 4, i: 4, treatment: 'Reduzieren', controls: 'A.5.17, A.6.3, A.8.5', rl: 2, ri: 4, status: 'In Behandlung', reviewDays: 45, me: true },
  { title: 'Ransomware verschlüsselt Fileserver und MES', asset: 'Produktionssteuerung (MES)', process: 'Fertigungsauftrag ausführen',
    threat: 'Schadsoftware über ungepatchte Systeme', l: 3, i: 5, treatment: 'Reduzieren', controls: 'A.8.7, A.8.8, A.8.13', rl: 2, ri: 4, status: 'In Behandlung', reviewDays: -10 },
  { title: 'Verlust von Kundendaten durch Fehlversand', asset: 'Kundenstammdaten (CRM)', process: 'Kundenauftrag abwickeln',
    threat: 'Falsche Empfänger, fehlende DLP-Regeln', l: 3, i: 4, treatment: 'Reduzieren', controls: 'A.5.14, A.8.12', rl: 2, ri: 3, status: 'Offen', reviewDays: 20, me: true },
  { title: 'Ausfall des Cloud-ERP', asset: 'Finanzbuchhaltung', threat: 'Ausfall des Anbieters', l: 2, i: 4, treatment: 'Übertragen',
    controls: 'A.5.23, A.5.30', rl: 2, ri: 3, status: 'Behandelt', reviewDays: 120 },
  { title: 'Unberechtigter Zugriff auf Personaldossiers', asset: 'Personaldossiers', threat: 'Zu weit gefasste Berechtigungen',
    l: 2, i: 5, treatment: 'Reduzieren', controls: 'A.5.15, A.5.18, A.8.3', rl: 1, ri: 5, status: 'Behandelt', reviewDays: 90 },
  { title: 'Diebstahl eines Notebooks', asset: 'Notebooks Mitarbeitende', threat: 'Verlust unterwegs', l: 3, i: 2,
    treatment: 'Reduzieren', controls: 'A.7.9, A.8.1, A.8.24', rl: 2, ri: 1, status: 'Behandelt', reviewDays: 150 },
  { title: 'Abfluss von Konstruktionsdaten an Mitbewerber', asset: 'Konstruktionsdaten', process: 'Produkt entwickeln',
    threat: 'Austretende Mitarbeitende, private Cloud-Speicher', l: 2, i: 5, treatment: 'Reduzieren', controls: 'A.5.11, A.6.5, A.8.12', status: 'Offen', reviewDays: 10 },
  { title: 'Stromausfall im Serverraum', asset: 'Serverraum Hauptsitz', threat: 'Netzstörung, fehlende USV-Wartung', l: 2, i: 3,
    treatment: 'Akzeptieren', controls: 'A.7.11', rl: 2, ri: 3, status: 'Akzeptiert', reviewDays: 200 },
  { title: 'Lieferant mit Datenzugriff ohne Sicherheitsnachweis', process: 'Lieferanten bewerten', threat: 'Unzureichende Lieferantenprüfung',
    l: 3, i: 3, treatment: 'Reduzieren', controls: 'A.5.19, A.5.20, A.5.22', rl: 2, ri: 2, status: 'In Behandlung', reviewDays: 30 },
  { title: 'Fehlende Wiederherstellbarkeit von Backups', asset: 'Microsoft 365 Tenant', process: 'Datensicherung überwachen',
    threat: 'Ungetestete Sicherungen', l: 2, i: 4, treatment: 'Reduzieren', controls: 'A.8.13, A.5.30', rl: 1, ri: 4, status: 'Behandelt', reviewDays: 60 }
];

export const DEMO_CHANCES: IDemoRisk[] = [
  { title: 'Mehr Direktaufträge über den Webshop', process: 'Kundenauftrag abwickeln', threat: 'Kunden bestellen zunehmend online; weniger manuelle Erfassung',
    l: 4, i: 3, treatment: 'Reduzieren', controls: '', status: 'In Behandlung', reviewDays: 90, type: 'Chance', me: true },
  { title: 'Rahmenverträge mit Schlüssellieferanten', process: 'Material bestellen', threat: 'Bessere Konditionen und Liefersicherheit',
    l: 3, i: 3, treatment: 'Reduzieren', controls: '', status: 'Offen', reviewDays: 120, type: 'Chance' }
];

export const DEMO_KPIS: IDemoKpi[] = [
  { title: 'Liefertermintreue', process: 'Kundenauftrag abwickeln', target: 95, actual: 96.4, unit: '%', frequency: 'Monatlich', measuredDays: -12, me: true },
  { title: 'Durchlaufzeit Bestellung bis Versand', process: 'Kundenauftrag abwickeln', target: 48, actual: 52, unit: 'Stunden', lower: true, frequency: 'Monatlich', measuredDays: -40, me: true,
    note: 'Engpass in der Kommissionierung während der Inventurwochen.' },
  { title: 'Reklamationsquote', process: 'Reklamation bearbeiten', target: 0.5, actual: 0.4, unit: '%', lower: true, frequency: 'Quartalsweise', measuredDays: -30, me: true },
  { title: 'Bearbeitungszeit Reklamationen', process: 'Reklamation bearbeiten', target: 10, actual: 10.8, unit: 'Arbeitstage', lower: true, frequency: 'Quartalsweise', measuredDays: -30 },
  { title: 'Anteil A-Lieferanten', process: 'Lieferanten bewerten', target: 70, actual: 58, unit: '%', frequency: 'Halbjährlich', measuredDays: -60 },
  { title: 'Durchgeführte interne Audits', process: 'Interne Audits durchführen', target: 100, actual: 80, unit: '%', frequency: 'Jährlich', measuredDays: -90, me: true },
  { title: 'Erfolgreiche Restore-Tests', process: 'Datensicherung überwachen', target: 4, actual: 4, unit: 'pro Jahr', frequency: 'Quartalsweise', measuredDays: -20 },
  { title: 'Teilnahme Sicherheitsschulung', process: 'Neue Mitarbeitende einführen', target: 100, unit: '%', frequency: 'Jährlich' }
];

export const DEMO_AUDITS: IDemoAudit[] = [
  { title: 'Internes Audit Auftragsabwicklung', type: 'Internes Audit', days: -60, status: 'Abgeschlossen',
    processes: ['Kundenauftrag abwickeln', 'Bonität prüfen'], scope: 'ISO 9001 Kap. 8.2, 8.5; ISO 27001 A.5.14',
    result: '2 Abweichungen (geringfügig), 3 Verbesserungspotenziale', me: true },
  { title: 'Internes Audit Informatik', type: 'Internes Audit', days: -20, status: 'Bericht erstellt',
    processes: ['Datensicherung überwachen', 'Berechtigungen überprüfen'], scope: 'ISO 27001 A.5.15–A.5.18, A.8.13', result: '1 Abweichung: Rezertifizierung nicht dokumentiert' },
  { title: 'Lieferantenaudit Logistikpartner', type: 'Lieferantenaudit', days: 25, status: 'Geplant', processes: ['Ware versenden'], scope: 'Datenschutz, Vertraulichkeit Lieferdaten' },
  { title: 'Zertifizierungsaudit ISO/IEC 27001 (Stufe 1)', type: 'Zertifizierungsaudit', days: 75, status: 'Geplant',
    processes: ['Interne Audits durchführen', 'Risiken und Chancen bewerten'], scope: 'Gesamtes ISMS', me: true }
];

export const DEMO_ACTIONS: IDemoAction[] = [
  { title: 'Rezertifizierung der Berechtigungen dokumentieren', source: 'Audit', type: 'Korrekturmassnahme', audit: 'Internes Audit Informatik',
    cause: 'Ablauf nicht beschrieben, Nachweis fehlte', dueDays: -5, status: 'In Arbeit', process: 'Berechtigungen überprüfen', me: true },
  { title: 'Checkliste Auftragserfassung ergänzen', source: 'Audit', type: 'Korrektur', audit: 'Internes Audit Auftragsabwicklung',
    dueDays: -30, status: 'Umgesetzt', process: 'Kundenauftrag abwickeln' },
  { title: 'Phishing-Simulation quartalsweise einführen', source: 'Risiko', type: 'Verbesserung', risk: 'Phishing führt zu kompromittiertem Konto',
    dueDays: 20, status: 'Offen', me: true },
  { title: 'DLP-Regeln für Kundendaten aktivieren', source: 'Risiko', type: 'Korrekturmassnahme', risk: 'Verlust von Kundendaten durch Fehlversand',
    dueDays: 40, status: 'Offen' },
  { title: 'Patch-Management für MES-Server festlegen', source: 'Risiko', type: 'Korrekturmassnahme', risk: 'Ransomware verschlüsselt Fileserver und MES',
    cause: 'Produktionsrechner ausserhalb des Update-Zyklus', dueDays: -12, status: 'Offen', process: 'Anlagen instand halten' },
  { title: 'Fehlversand: Empfängerprüfung im Mailclient', source: 'Sicherheitsvorfall', type: 'Korrekturmassnahme', dueDays: 10, status: 'In Arbeit', me: true },
  { title: 'Reklamationsquote monatlich auswerten', source: 'Management-Review', type: 'Verbesserung', dueDays: 60, status: 'Offen', process: 'Reklamation bearbeiten' },
  { title: 'Lieferantenbewertung um Sicherheitsfragen erweitern', source: 'Audit', type: 'Verbesserung', dueDays: -45, status: 'Wirksam', process: 'Lieferanten bewerten' }
];

export const DEMO_SUPPLIERS: IDemoSupplier[] = [
  { title: 'Cloud-ERP-Anbieter', service: 'ERP als Software-as-a-Service', criticality: 'Hoch', data: 'Ja', certs: 'ISO 27001, SOC 2', rating: 'A', reviewDays: 120, me: true },
  { title: 'IT-Dienstleister Infrastruktur', service: 'Betrieb Netzwerk und Clients', criticality: 'Hoch', data: 'Ja', certs: 'ISO 27001', rating: 'A', reviewDays: 15 },
  { title: 'Logistikpartner', service: 'Transport und Lager', criticality: 'Mittel', data: 'Ja', certs: 'ISO 9001', rating: 'B', reviewDays: -20 },
  { title: 'Aktenvernichtung', service: 'Datenträgervernichtung', criticality: 'Mittel', data: 'Ja', certs: 'DIN 66399', rating: 'A', reviewDays: 210 },
  { title: 'Reinigungsfirma', service: 'Büroreinigung', criticality: 'Niedrig', data: 'Nein', certs: '–', rating: 'B', reviewDays: 300 },
  { title: 'Druckerei', service: 'Kataloge und Drucksachen', criticality: 'Niedrig', data: 'Nein', certs: 'ISO 14001', rating: 'C', reviewDays: 40 }
];

export const DEMO_INCIDENTS: IDemoIncident[] = [
  { title: 'Phishing-Mail mit Link zu gefälschter Anmeldeseite', days: -40, severity: 'Mittel', category: 'Phishing', breach: 'Nein', status: 'Abgeschlossen',
    description: 'Drei Mitarbeitende erhielten eine gefälschte Login-Seite; ein Konto gab Zugangsdaten ein.',
    measures: 'Passwort zurückgesetzt, Sitzungen widerrufen, MFA geprüft.', lessons: 'Meldeknopf im Mailclient bekannter machen.', me: true },
  { title: 'Offerte an falschen Kunden versendet', days: -14, severity: 'Mittel', category: 'Fehlversand', breach: 'Ja', status: 'Behoben',
    description: 'Offerte mit Preisen und Ansprechperson an falsche Adresse gesendet.', measures: 'Empfänger um Löschung gebeten, Bestätigung erhalten.' },
  { title: 'Ausfall Internetanbindung Werk', days: -6, severity: 'Hoch', category: 'Verfügbarkeit', breach: 'Nein', status: 'In Analyse',
    description: 'Vier Stunden ohne Verbindung, MES lokal weiterbetrieben.' },
  { title: 'USB-Stick mit Konstruktionsdaten verloren', days: -2, severity: 'Hoch', category: 'Datenverlust', breach: 'Unklar', status: 'Gemeldet',
    description: 'Unverschlüsselter Stick nach Kundenbesuch nicht mehr auffindbar.', me: true }
];

export const DEMO_LEGAL: IDemoLegal[] = [
  { title: 'Datenschutzgesetz (DSG)', source: 'SR 235.1', type: 'Gesetz', requirement: 'Bearbeitungsverzeichnis, Datensicherheit, Meldung von Datensicherheitsverletzungen an den EDÖB.', status: 'Teilweise erfüllt', reviewDays: 30, me: true },
  { title: 'Datenschutz-Grundverordnung (DSGVO)', source: 'EU 2016/679', type: 'Gesetz', requirement: 'Gilt für Kundschaft in der EU: Informationspflichten, Auftragsbearbeitung.', status: 'Teilweise erfüllt', reviewDays: 60 },
  { title: 'Aufbewahrung von Geschäftsbüchern', source: 'OR Art. 958f', type: 'Gesetz', requirement: 'Aufbewahrung von Geschäftsbüchern und Belegen während 10 Jahren.', status: 'Erfüllt', reviewDays: 180 },
  { title: 'Kundenvertrag Rahmenvereinbarung Grosskunde', source: 'Vertrag', type: 'Vertrag', requirement: 'Meldung von Sicherheitsvorfällen innert 24 Stunden, jährlicher Sicherheitsnachweis.', status: 'Erfüllt', reviewDays: -15 },
  { title: 'ISO/IEC 27001:2022', source: 'Norm', type: 'Norm', requirement: 'Anforderungen an das ISMS inkl. Anhang A.', status: 'Teilweise erfüllt', reviewDays: 90 },
  { title: 'Richtlinie Mobile Geräte', source: 'Interne Vorgabe', type: 'Interne Vorgabe', requirement: 'Verschlüsselung und Verwaltung aller mobilen Geräte.', status: 'Erfüllt', reviewDays: 240 }
];

export const DEMO_TRAININGS: IDemoTraining[] = [
  { title: 'Sensibilisierung Informationssicherheit 2026', topic: 'Informationssicherheit', days: -90, nextDays: 275, evidence: 'Präsentation, Teilnehmerliste, Quiz (Ø 86 %)' },
  { title: 'Datenschutz für Vertrieb und Kundenservice', topic: 'Datenschutz', days: -30, nextDays: 335, evidence: 'Workshop mit Fallbeispielen' },
  { title: 'Einführung neue Mitarbeitende Q4', topic: 'Einführung', days: -10, nextDays: 80, evidence: 'Einführungsplan, Checkliste erster Arbeitstag' },
  { title: 'Notfallübung Wiederherstellung ERP', topic: 'Notfallübung', days: -150, nextDays: -5, evidence: 'Protokoll: Wiederherstellung in 3 h 40 min' }
];

/** Umsetzungsstand der Anwendbarkeitserklärung (übrige Massnahmen: anwendbar, nicht umgesetzt). */
export const DEMO_SOA: { done: string[]; partial: string[]; notApplicable: [string, string][] } = {
  done: ['A.5.1', 'A.5.2', 'A.5.3', 'A.5.4', 'A.5.9', 'A.5.10', 'A.5.12', 'A.5.15', 'A.5.16', 'A.5.17', 'A.5.18', 'A.5.23', 'A.5.24',
    'A.5.31', 'A.5.32', 'A.5.33', 'A.5.34', 'A.5.37', 'A.6.1', 'A.6.2', 'A.6.6', 'A.6.8', 'A.7.1', 'A.7.2', 'A.7.3', 'A.7.7', 'A.7.8',
    'A.8.1', 'A.8.2', 'A.8.5', 'A.8.7', 'A.8.13', 'A.8.15', 'A.8.17', 'A.8.20', 'A.8.24'],
  partial: ['A.5.7', 'A.5.11', 'A.5.13', 'A.5.14', 'A.5.19', 'A.5.20', 'A.5.22', 'A.5.25', 'A.5.26', 'A.5.29', 'A.5.30', 'A.6.3', 'A.6.5',
    'A.7.4', 'A.7.9', 'A.7.10', 'A.8.3', 'A.8.8', 'A.8.9', 'A.8.12', 'A.8.16', 'A.8.32'],
  notApplicable: [
    ['A.8.4', 'Keine eigene Softwareentwicklung, kein Quellcode im Unternehmen.'],
    ['A.8.25', 'Keine eigene Softwareentwicklung.'],
    ['A.8.26', 'Keine eigenen Anwendungen; Anforderungen über Lieferantenmanagement (A.5.20).'],
    ['A.8.27', 'Keine eigene Softwareentwicklung.'],
    ['A.8.28', 'Keine eigene Softwareentwicklung.'],
    ['A.8.29', 'Keine eigene Softwareentwicklung.'],
    ['A.8.30', 'Keine ausgelagerte Softwareentwicklung.'],
    ['A.8.31', 'Keine eigene Softwareentwicklung.'],
    ['A.8.33', 'Keine Testumgebungen mit produktiven Daten.']
  ]
};
