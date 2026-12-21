/**
 * Erzeugt die Sprachdateien aus den deutschen Texten und den Wörterbüchern in i18n/*.json.
 *
 *   node tools/i18n.mjs          – Dateien schreiben
 *   node tools/i18n.mjs --check  – nur fehlende Übersetzungen melden (Exit-Code 1, wenn welche fehlen)
 *
 * Quelle der Oberflächentexte ist src/loc/de-ch.js (Schlüssel → deutscher Text).
 * Die Wörterbücher übersetzen deutschen Text → Zielsprache; sie gelten für die SPFx-Sprachdateien,
 * für Datenbeschriftungen (t() in src/common/i18n.ts) und für die Webpart-Manifeste.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const LANGS = { en: ['en-us', 'en-gb'], fr: ['fr-fr', 'fr-ch'], it: ['it-it', 'it-ch'] };
const MANIFEST_LOCALES = { en: 'en-us', fr: 'fr-fr', it: 'it-it' };

const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const dicts = Object.fromEntries(Object.keys(LANGS).map(l => [l, JSON.parse(read(`i18n/${l}.json`))]));

// Deutsche Oberflächentexte
const de = {};
for (const m of read('src/loc/de-ch.js').matchAll(/^ {4}(\w+): ("(?:[^"\\]|\\.)*")/gm)) {
  de[m[1]] = JSON.parse(m[2]);
}

// t('…')-Literale im Quellcode (Datenbeschriftungen werden zur Laufzeit übersetzt)
const literals = new Set();
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) { if (!['loc', 'demo'].includes(e.name)) { walk(p); } return; }
  if (/\.tsx?$/.test(e.name)) {
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)) { literals.add(m[1].replace(/\\'/g, "'")); }
  }
});
walk(path.join(root, 'src'));

let missing = 0;
for (const [lang, dict] of Object.entries(dicts)) {
  const miss = [...new Set([...Object.values(de), ...literals])].filter(s => !(s in dict));
  if (miss.length) {
    missing += miss.length;
    console.log(`${lang}: ${miss.length} fehlende Übersetzungen`);
    miss.slice(0, 30).forEach(s => console.log(`  - ${s}`));
  }
}
if (check) {
  process.exit(missing ? 1 : 0);
}

const body = values => 'define([], function () {\n  return {\n' +
  Object.keys(values).sort().map(k => `    ${k}: ${JSON.stringify(values[k])}`).join(',\n') + '\n  };\n});\n';
fs.writeFileSync(path.join(root, 'src/loc/de-de.js'), body(de));
for (const [lang, locales] of Object.entries(LANGS)) {
  const values = Object.fromEntries(Object.entries(de).map(([k, v]) => [k, dicts[lang][v] || v]));
  locales.forEach(loc => fs.writeFileSync(path.join(root, `src/loc/${loc}.js`), body(values)));
}

// Wörterbücher für t() (Spalten, Auswahlwerte, Register, Meldungen)
const runtime = dicts;
fs.writeFileSync(path.join(root, 'src/common/i18n/dictionaries.ts'),
  '/* Automatisch erzeugt mit «node tools/i18n.mjs» aus i18n/*.json – nicht von Hand bearbeiten. */\n' +
  'export const DICTIONARIES: Record<string, Record<string, string>> = ' + JSON.stringify(runtime) + ';\n');

// Webpart-Manifeste: Gruppe, Titel und Beschreibung je Sprache
const wpDir = path.join(root, 'src/webparts');
for (const folder of fs.readdirSync(wpDir)) {
  for (const file of fs.readdirSync(path.join(wpDir, folder)).filter(f => f.endsWith('.manifest.json'))) {
    const p = path.join(wpDir, folder, file);
    const manifest = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const entry of manifest.preconfiguredEntries) {
      for (const field of ['title', 'description']) {
        const source = entry[field].default;
        entry[field] = { default: source, 'de-de': source };
        for (const [lang, loc] of Object.entries(MANIFEST_LOCALES)) {
          entry[field][loc] = dicts[lang][source] || source;
        }
      }
    }
    fs.writeFileSync(p, JSON.stringify(manifest, null, 2) + '\n');
  }
}
console.log(`Sprachdateien geschrieben (de, ${Object.keys(LANGS).join(', ')}).`);
