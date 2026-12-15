import { createContext, useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError, api } from '../config/apiClient';

export interface AuthUser {
  id: string;
  email: string;
  nom: string;
  prenom: string;
  organisationId: string;
  entiteId: string | null;
  statut: string;
}

interface AuthContextValue {
  // Session ouverte : le jeton est dans un cookie HttpOnly que la page ne lit
  // pas ; la session existe dès que /auth/me répond.
  session: { active: true } | null;
  user: AuthUser | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const chargerUtilisateurCourant = useCallback(async (): Promise<boolean> => {
    try {
      const { profile } = await api.get<{ profile: AuthUser }>('/auth/me');
      setUser(profile);
      return true;
    } catch {
      setUser(null);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  // Au chargement : le cookie de session (s'il existe et reste valide) suffit.
  useEffect(() => {
    void chargerUtilisateurCourant();
  }, [chargerUtilisateurCourant]);

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('sim:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sim:unauthorized', onUnauthorized);
  }, []);

  const signIn: AuthContextValue['signIn'] = async (email, password) => {
    try {
      // Le serveur pose le cookie de session (Set-Cookie) ; aucun jeton dans la réponse.
      await api.post('/auth/login', { email, password });
      if (!(await chargerUtilisateurCourant())) return { error: 'Connexion refusée par le navigateur (cookie de session bloqué).' };
      return { error: null };
    } catch (error) {
      return { error: error instanceof ApiError ? error.message : 'Échec de la connexion.' };
    }
  };

  const signOut = async () => {
    // v8.6.6 : le serveur révoque le jeton et efface le cookie (au mieux : on
    // se déconnecte localement même si l'appel échoue).
    if (user) await api.post('/auth/deconnexion', {}).catch(() => undefined);
    setUser(null);
  };

  const value: AuthContextValue = {
    session: user ? { active: true } : null,
    user,
    loading,
    signIn,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
