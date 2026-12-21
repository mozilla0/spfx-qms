// Ersatz für das Sprachmodul «QmsStrings» in Jest: liefert den Schlüssel als Text.
module.exports = new Proxy({}, { get: function (_target, key) { return String(key); } });
