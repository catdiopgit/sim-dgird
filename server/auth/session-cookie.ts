import type { NextFunction, Request, Response } from 'express';

// Jeton de session dans un cookie HttpOnly (test de sécurité SENUM, constat V3) :
// le navigateur l'envoie tout seul, aucun script de la page ne peut le lire.
// - HttpOnly : invisible pour JavaScript (une faille XSS ne peut pas le voler) ;
// - SameSite=Strict : jamais envoyé par une requête venue d'un autre site ;
// - Secure : dès que le SIM est servi en HTTPS (req.secure, ou COOKIE_SECURE=true
//   quand le TLS est terminé en amont sans X-Forwarded-Proto) ;
// - Path=/api : envoyé seulement aux appels de l'API.
// L'en-tête « Authorization: Bearer » reste accepté pour les scripts
// (tests, chargement de démonstration), qui lisent le jeton dans Set-Cookie.
export const COOKIE_SESSION = 'sim_session';
const CHEMIN = '/api';

function securise(req: Request): boolean {
  return req.secure || process.env.COOKIE_SECURE === 'true';
}

export function poserCookieSession(req: Request, res: Response, jeton: string): void {
  // Même durée de vie que le jeton (champ exp, en secondes).
  let maxAge: number | undefined;
  try {
    const exp = JSON.parse(Buffer.from(jeton.split('.')[1], 'base64url').toString('utf8')).exp;
    if (typeof exp === 'number') maxAge = Math.max(0, exp * 1000 - Date.now());
  } catch {
    maxAge = undefined;
  }
  res.cookie(COOKIE_SESSION, jeton, { httpOnly: true, sameSite: 'strict', secure: securise(req), path: CHEMIN, maxAge });
}

export function effacerCookieSession(req: Request, res: Response): void {
  res.clearCookie(COOKIE_SESSION, { httpOnly: true, sameSite: 'strict', secure: securise(req), path: CHEMIN });
}

export function lireCookieSession(req: Request): string | null {
  const entete = req.headers?.cookie;
  if (!entete) return null;
  for (const morceau of entete.split(';')) {
    const i = morceau.indexOf('=');
    if (i > 0 && morceau.slice(0, i).trim() === COOKIE_SESSION) {
      const valeur = morceau.slice(i + 1).trim();
      try {
        return decodeURIComponent(valeur) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

// Protection CSRF, en plus de SameSite=Strict : toute requête qui modifie des
// données en s'authentifiant par le cookie doit porter l'en-tête X-SIM-Requete,
// qu'un formulaire ou un lien d'un autre site ne peut pas ajouter.
export const ENTETE_CSRF = 'x-sim-requete';
const METHODES_SURES = new Set(['GET', 'HEAD', 'OPTIONS']);

export function protectionCsrf(req: Request, res: Response, next: NextFunction): void {
  if (METHODES_SURES.has(req.method) || req.headers.authorization || !lireCookieSession(req)) return next();
  if (!req.headers[ENTETE_CSRF]) {
    res.status(403).json({ statusCode: 403, message: 'Requête refusée : en-tête de sécurité manquant.' });
    return;
  }
  next();
}
