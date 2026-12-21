/* eslint-disable no-script-url */
import { sanitizeSvg } from '../svg';

const NS: string = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';

function clean(body: string): string {
  return sanitizeSvg(`<svg ${NS} viewBox="0 0 100 50">${body}</svg>`).svg.outerHTML;
}

describe('sanitizeSvg – removes active content', () => {
  it('script elements and event handlers', () => {
    const out: string = clean('<script>alert(1)</script><rect onload="alert(1)" onclick="x()" width="10" height="10"/>');
    expect(out).not.toMatch(/script|onload|onclick|alert/i);
    expect(out).toContain('<rect');
  });

  it('javascript: links, also obfuscated with control characters', () => {
    expect(clean('<a href="javascript:alert(1)"><text>x</text></a>')).not.toMatch(/javascript/i);
    expect(clean('<a xlink:href="java&#9;script:alert(1)"><text>x</text></a>')).not.toMatch(/script:/i);
  });

  it('animate/set that rewrite href afterwards (bypass of the old blacklist)', () => {
    const out: string = clean('<a><animate attributeName="href" values="javascript:alert(1)"/><set attributeName="href" to="javascript:alert(2)"/><text>x</text></a>');
    expect(out).not.toMatch(/animate|<set|javascript/i);
  });

  it('HTML iframes and forms inside foreignObject', () => {
    const out: string = clean('<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">' +
      '<iframe src="https://evil.example"></iframe><img src="x" onerror="alert(1)"/><form action="https://evil.example"></form></div></foreignObject>');
    expect(out).not.toMatch(/iframe|onerror|<form|evil/i);
  });

  it('external resources via use, image and style', () => {
    const out: string = clean('<use href="https://evil.example/sprite.svg#a"/><image href="https://evil.example/track.png"/>' +
      '<style>@import url(https://evil.example/x.css); rect{fill:red}</style><rect style="fill:url(https://evil.example/p)" width="1" height="1"/>');
    expect(out).not.toMatch(/evil/i);
  });
});

describe('sanitizeSvg – keeps diagrams intact', () => {
  it('draw.io cells with HTML labels and data attributes', () => {
    const out: string = clean('<g data-cell-id="7"><rect width="80" height="40"/><g><switch><foreignObject width="80" height="40">' +
      '<div xmlns="http://www.w3.org/1999/xhtml"><div>Auftrag erfassen</div></div></foreignObject><text>Auftrag erfassen</text></switch></g></g>');
    expect(out).toContain('data-cell-id="7"');
    expect(out).toContain('Auftrag erfassen');
    expect(out.toLowerCase()).toContain('foreignobject');
  });

  it('internal references, embedded images and external links (new tab)', () => {
    const out: string = clean('<defs><marker id="m"><path d="M0,0L5,5"/></marker></defs><use href="#m"/>' +
      '<image href="data:image/png;base64,iVBORw0KGgo=" width="1" height="1"/><a href="https://example.com"><text>Link</text></a>');
    expect(out).toContain('href="#m"');
    expect(out).toContain('data:image/png');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('noopener');
  });

  it('reports invalid files', () => {
    expect(() => sanitizeSvg('<svg')).toThrow('invalidSvg');
    expect(() => sanitizeSvg('<html xmlns="http://www.w3.org/1999/xhtml"></html>')).toThrow('noSvgRoot');
  });
});
