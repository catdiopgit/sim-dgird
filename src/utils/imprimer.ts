// Impression d'une zone de l'écran dans un cadre (iframe) dédié, au format A4.
//
// v8.6.4 : l'impression directe de la page (window.print + règles @media
// print) imprimait aussi la fenêtre modale et la mise en page de
// l'application : page blanche en tête, contenu décalé et coupé à gauche.
// Ici, seule la zone est recopiée dans un document vierge qui reprend les
// feuilles de style de l'application, puis imprimée seule.
const REGLES_IMPRESSION = `
  @page { size: A4 portrait; margin: 12mm; }
  html, body { background: #fff !important; color: #161a18; margin: 0; padding: 0; }
  body * { visibility: visible !important; }
  .zone-imprimable { position: static !important; width: 100% !important; max-width: 100% !important; box-sizing: border-box; }
  .zone-imprimable * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .zone-imprimable table { max-width: 100%; }
  .zone-imprimable td, .zone-imprimable th { overflow-wrap: anywhere; word-break: break-word; }
  .zone-imprimable tr, .zone-imprimable img, .bloc-insecable { break-inside: avoid; page-break-inside: avoid; }
`;

// Feuille construite dans le document du cadre (avec le constructeur de sa
// propre fenêtre) ; navigateur trop ancien : balise <style>.
function appliquerRegles(doc: Document, fenetre: Window, regles: string): void {
  const Feuille = (fenetre as Window & typeof globalThis).CSSStyleSheet;
  if ('adoptedStyleSheets' in doc && Feuille && 'replaceSync' in Feuille.prototype) {
    const feuille = new Feuille();
    feuille.replaceSync(regles);
    doc.adoptedStyleSheets = [feuille];
    return;
  }
  const balise = doc.createElement('style');
  balise.textContent = regles;
  doc.head.appendChild(balise);
}

// Les attributs style="…" de la copie peuvent être refusés par la CSP : on
// les réapplique par le CSSOM (element.style), qu'elle autorise.
function recopierStylesEnLigne(source: Element, copie: Element): void {
  // Mêmes sélecteurs des deux côtés : la copie garde les attributs (même
  // refusés), les listes se correspondent. Pas d'instanceof : les nœuds de la
  // copie appartiennent à la fenêtre du cadre.
  const sources = [source, ...source.querySelectorAll('[style]')];
  const copies = [copie, ...copie.querySelectorAll('[style]')];
  sources.forEach((s, i) => {
    const c = copies[i] as (Element & ElementCSSInlineStyle) | undefined;
    const styleSource = (s as Element & ElementCSSInlineStyle).style;
    if (c?.style && styleSource && s.getAttribute('style')) c.style.cssText = styleSource.cssText;
  });
}

export function imprimerZone(element: HTMLElement | null, titre = 'Impression'): void {
  if (!element) return;
  document.getElementById('cadre-impression-sim')?.remove();

  const cadre = document.createElement('iframe');
  cadre.id = 'cadre-impression-sim';
  cadre.setAttribute('aria-hidden', 'true');
  cadre.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(cadre);

  const doc = cadre.contentDocument;
  const fenetre = cadre.contentWindow;
  if (!doc || !fenetre) return;

  // Le cadre hérite de la CSP de la page (style-src 'self', sans
  // 'unsafe-inline') : ni balise <style>, ni attribut style="…" écrit en HTML.
  // Feuilles de l'application : balises <link> (fichiers du SIM, autorisés) ;
  // règles d'impression et styles injectés en développement : feuille
  // construite (CSSOM) ; zone : copie de nœuds, styles en ligne recopiés en CSSOM.
  const liens = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((n) => n.outerHTML).join('\n');
  const reglesPage = [...document.querySelectorAll('style')].map((n) => n.textContent ?? '').join('\n');

  doc.open();
  doc.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${titre.replace(/</g, '&lt;')}</title>
${liens}</head><body></body></html>`);
  doc.close();
  appliquerRegles(doc, fenetre, `${reglesPage}\n${REGLES_IMPRESSION}`);
  const copie = doc.importNode(element, true);
  recopierStylesEnLigne(element, copie);
  doc.body.appendChild(copie);

  let lance = false;
  const lancer = () => {
    if (lance) return;
    lance = true;
    fenetre.focus();
    fenetre.print();
    // Le cadre reste le temps de l'impression ; il est retiré à la suivante
    // ou après un délai.
    window.setTimeout(() => cadre.remove(), 60_000);
  };

  // Attendre les images (logo, QR code) avant d'imprimer.
  const images = [...doc.images].filter((img) => !img.complete);
  if (images.length === 0) {
    window.setTimeout(lancer, 150);
  } else {
    let restantes = images.length;
    const fin = () => {
      restantes -= 1;
      if (restantes <= 0) window.setTimeout(lancer, 100);
    };
    images.forEach((img) => {
      img.addEventListener('load', fin, { once: true });
      img.addEventListener('error', fin, { once: true });
    });
    window.setTimeout(lancer, 3000);
  }
}
