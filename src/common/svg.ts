/**
 * Sichere Aufbereitung von SVG-Dateien (BPMN-Exporte aus draw.io, Signavio, Visio, bpmn.io …).
 *
 * Bereinigt wird mit DOMPurify (Positivliste für SVG, SVG-Filter und HTML in foreignObject),
 * ergänzt um QMS-spezifische Regeln:
 * - keine externen Ressourcen: `use`, `image`, `feImage` dürfen nur auf Anker (#id) oder eingebettete Bilder zeigen
 * - `<style>` ohne `@import` und ohne externe `url(...)`
 * - Links nur http(s), mailto und relative Ziele; immer neuer Tab mit `noopener`
 * - keine Animationen (`animate`, `set` …), mit denen sich Attribute wie `href` nachträglich setzen lassen
 */
import DOMPurify from 'dompurify';

export interface ISanitizedSvg {
  svg: SVGSVGElement;
  width: number;
  height: number;
}

const FORBID_TAGS: string[] = ['script', 'iframe', 'object', 'embed', 'audio', 'video', 'meta', 'link', 'base', 'form', 'input',
  'button', 'textarea', 'select', 'animate', 'animatemotion', 'animatetransform', 'animatecolor', 'set', 'discard', 'handler', 'listener'];
const RESOURCE_TAGS: string[] = ['use', 'image', 'feimage', 'pattern', 'textpath', 'mpath', 'filter', 'lineargradient', 'radialgradient'];
const SAFE_LINK: RegExp = /^(?:#|https?:|mailto:|\/(?!\/)|\.{0,2}\/|[^:]*$)/i;
const EMBEDDED_IMAGE: RegExp = /^data:image\/(?:png|jpe?g|gif|webp|bmp);/i;
const EXTERNAL_CSS: RegExp = /@import|url\(\s*['"]?\s*(?!#|data:image\/(?:png|jpe?g|gif|webp|bmp);)[^)]*\)/i;

let purifier: ReturnType<typeof DOMPurify> | undefined;

/** Eigene DOMPurify-Instanz, damit die Hooks keine anderen Komponenten beeinflussen. */
function getPurifier(): ReturnType<typeof DOMPurify> {
  if (purifier) {
    return purifier;
  }
  const p: ReturnType<typeof DOMPurify> = DOMPurify(window);
  p.addHook('uponSanitizeElement', (node: Node, data) => {
    if (data.tagName === 'style' && EXTERNAL_CSS.test(node.textContent || '')) {
      node.textContent = '';
    }
  });
  p.addHook('uponSanitizeAttribute', (node: Element, data) => {
    const name: string = data.attrName.toLowerCase();
    const value: string = stripControl(data.attrValue || '');
    if (name === 'style' && EXTERNAL_CSS.test(value)) {
      data.keepAttr = false;
      return;
    }
    if (name !== 'href' && name !== 'xlink:href' && name !== 'src') {
      return;
    }
    const tag: string = node.nodeName.toLowerCase();
    if (RESOURCE_TAGS.indexOf(tag) >= 0) {
      // Ressourcen nur aus dem Diagramm selbst oder eingebettet – nie nachladen
      data.keepAttr = value.charAt(0) === '#' || (tag !== 'use' && EMBEDDED_IMAGE.test(value));
      if (data.keepAttr && EMBEDDED_IMAGE.test(value)) {
        data.forceKeepAttr = true; // DOMPurify erlaubt data: sonst nur bei <img>
      }
      return;
    }
    if (!SAFE_LINK.test(value)) {
      data.keepAttr = false;
    }
  });
  p.addHook('afterSanitizeAttributes', (node: Element) => {
    if (node.nodeName.toLowerCase() === 'a') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
  purifier = p;
  return p;
}

/** Entfernt Leer- und Steuerzeichen (Umgehungen wie «java\tscript:»). */
function stripControl(value: string): string {
  let out: string = '';
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 32) {
      out += value.charAt(i);
    }
  }
  return out;
}

export function sanitizeSvg(text: string): ISanitizedSvg {
  // 1. Gültigkeit als XML prüfen (klare Fehlermeldung statt leerem Bild)
  const doc: Document = new DOMParser().parseFromString(text, 'image/svg+xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('invalidSvg');
  }
  if (doc.documentElement.nodeName.toLowerCase() !== 'svg') {
    throw new Error('noSvgRoot');
  }

  // 2. Bereinigen (Positivliste) – Eingabe ist das serialisierte Wurzelelement, ohne Prolog/Doctype
  const fragment: DocumentFragment = getPurifier().sanitize(new XMLSerializer().serializeToString(doc.documentElement), {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    FORBID_TAGS,
    // foreignObject: HTML-Beschriftungen von draw.io; use: interne Verweise (Marker, Symbole) – href nur «#…», siehe Hook
    ADD_TAGS: ['foreignObject', 'use'],
    ADD_ATTR: ['target'],
    ALLOW_UNKNOWN_PROTOCOLS: false,
    RETURN_DOM_FRAGMENT: true
  }) as unknown as DocumentFragment;
  const root: Element | null = fragment.querySelector('svg');
  if (!root) {
    throw new Error('noSvgRoot');
  }

  const size: { width: number; height: number } = naturalSize(root);
  const svg: SVGSVGElement = document.importNode(root, true) as unknown as SVGSVGElement;
  if (!svg.getAttribute('viewBox')) {
    svg.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
  }
  svg.setAttribute('width', String(size.width));
  svg.setAttribute('height', String(size.height));
  svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
  svg.removeAttribute('style');
  svg.setAttribute('focusable', 'false');
  return { svg, width: size.width, height: size.height };
}

function naturalSize(root: Element): { width: number; height: number } {
  const viewBox: string | null = root.getAttribute('viewBox');
  if (viewBox) {
    const parts: number[] = viewBox.split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  const w: number = parseFloat(root.getAttribute('width') || '');
  const h: number = parseFloat(root.getAttribute('height') || '');
  return { width: w > 0 ? w : 1200, height: h > 0 ? h : 800 };
}

const SHAPE_SELECTOR: string = 'rect, path, ellipse, circle, polygon';

function hasOwnShape(el: Element): boolean {
  const shapes: Element[] = Array.prototype.slice.call(el.querySelectorAll(SHAPE_SELECTOR));
  return shapes.some(s => !closestTag(s, 'foreignobject', el));
}

function closestTag(el: Element, tag: string, stop: Element): Element | undefined {
  let cur: Element | null = el.parentElement;
  while (cur && cur !== stop) {
    if (cur.nodeName.toLowerCase() === tag) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return undefined;
}

export interface IDiagramLabel {
  /** Elemente, die als Einheit hervorgehoben werden (Form + Beschriftung). */
  targets: Element[];
  text: string;
}

/**
 * Sucht Beschriftungen von BPMN-Elementen. Beschriftungen werden pro Gruppe zusammengesetzt,
 * damit mehrzeilige Texte («Kreditkarten-» / «buchungen erfassen») als ein Name erkannt werden.
 */
export function collectLabels(svg: SVGSVGElement): IDiagramLabel[] {
  const labelNodes: Element[] = Array.prototype.slice.call(svg.querySelectorAll('text, foreignObject'));
  const byContainer: Map<Element, Element[]> = new Map<Element, Element[]>();
  labelNodes.forEach(node => {
    if (node.nodeName.toLowerCase() === 'text' && closestTag(node, 'switch', svg) &&
      (closestTag(node, 'switch', svg) as Element).querySelector('foreignObject')) {
      return; // Fallback-Text von draw.io ignorieren (foreignObject gewinnt)
    }
    let container: Element | null = node.parentElement;
    while (container && container.nodeName.toLowerCase() !== 'g' && container !== svg) {
      container = container.parentElement;
    }
    if (!container || container === svg) {
      return;
    }
    const list: Element[] = byContainer.get(container) || [];
    list.push(node);
    byContainer.set(container, list);
  });

  const result: IDiagramLabel[] = [];
  byContainer.forEach((nodes, container) => {
    if (nodes.length > 6) {
      return; // Sammelgruppe (z. B. ganzes Diagramm) – keine Einzelbeschriftung
    }
    const text: string = nodes.map(n => (n.textContent || '').trim()).filter(Boolean).join('\n');
    if (!text || text.length > 160) {
      return;
    }
    result.push({ targets: [resolveShapeContainer(container, nodes.length, svg)], text });
    return;
  });
  return result;
}

/**
 * Findet zur Beschriftung das Element, das auch die Form enthält:
 * draw.io-Zelle (data-cell-id), bpmn.io-Element (data-element-id) oder die nächste
 * übergeordnete Gruppe mit Form, die keine weiteren Beschriftungen enthält.
 */
function resolveShapeContainer(container: Element, labelCount: number, svg: SVGSVGElement): Element {
  let cur: Element = container;
  for (let level = 0; level < 4; level++) {
    if (cur.hasAttribute('data-cell-id') || cur.hasAttribute('data-element-id')) {
      return cur;
    }
    if (hasOwnShape(cur)) {
      return cur;
    }
    const parent: Element | null = cur.parentElement;
    if (!parent || parent === svg || parent.nodeName.toLowerCase() !== 'g') {
      break;
    }
    if (parent.querySelectorAll('text, foreignObject').length > labelCount * 2) {
      break; // übergeordnete Gruppe enthält weitere Beschriftungen (Lane, Pool …)
    }
    cur = parent;
  }
  const prev: Element | null = container.previousElementSibling;
  return prev && prev.nodeName.toLowerCase() === 'g' && hasOwnShape(prev) ? prev : container;
}
