import * as React from 'react';

// Remplace le paquet « react-style-singleton » (alias dans vite.config.ts).
// Celui-ci injecte une balise <style> à l'ouverture d'une fenêtre modale
// (blocage du défilement de la page par react-remove-scroll, utilisé par Radix),
// ce que refuse la CSP du SIM : style-src 'self', sans 'unsafe-inline' (test de
// sécurité SENUM, constat V4). Même API, mais les règles passent par une feuille
// de style construite (CSSStyleSheet + adoptedStyleSheets) : du CSSOM, que la
// CSP n'interdit pas. Navigateur trop ancien : retour à la balise <style>.

interface Feuille {
  add: (style: string) => void;
  remove: () => void;
}

const feuillesConstruites = typeof document !== 'undefined' && 'adoptedStyleSheets' in Document.prototype && 'replaceSync' in CSSStyleSheet.prototype;

export const stylesheetSingleton = (): Feuille => {
  let compteur = 0;
  let feuille: CSSStyleSheet | null = null;
  let balise: HTMLStyleElement | null = null;
  return {
    add(style: string) {
      if (compteur === 0) {
        if (feuillesConstruites) {
          feuille = new CSSStyleSheet();
          feuille.replaceSync(style);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, feuille];
        } else if (typeof document !== 'undefined') {
          balise = document.createElement('style');
          balise.appendChild(document.createTextNode(style));
          (document.head || document.getElementsByTagName('head')[0]).appendChild(balise);
        }
      }
      compteur++;
    },
    remove() {
      compteur--;
      if (compteur > 0) return;
      if (feuille) {
        const retiree = feuille;
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((f) => f !== retiree);
        feuille = null;
      }
      if (balise) {
        balise.parentNode?.removeChild(balise);
        balise = null;
      }
    },
  };
};

export const styleHookSingleton = () => {
  const feuille = stylesheetSingleton();
  return (styles: string, dynamique?: boolean) => {
    React.useEffect(() => {
      feuille.add(styles);
      return () => feuille.remove();
      // Même comportement que l'original : styles relus seulement s'ils sont dynamiques.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [styles && dynamique]);
  };
};

export const styleSingleton = () => {
  const useStyle = styleHookSingleton();
  const Feuille = ({ styles, dynamic }: { styles: string; dynamic?: boolean }) => {
    useStyle(styles, dynamic);
    return null;
  };
  return Feuille;
};
