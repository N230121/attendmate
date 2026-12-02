import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { ALLOWED_FACULTY_EMAIL, isAllowedFacultyEmail } from '../lib/constants';

const AuthContext = createContext(null);

const GOOGLE_TOKEN_STORAGE_KEY = 'attendmate_google_provider_token';
const GOOGLE_SHEETS_SCOPES =
  'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [faculty, setFaculty] = useState(null);
  const [googleAccessToken, setGoogleAccessToken] = useState(() =>
    sessionStorage.getItem(GOOGLE_TOKEN_STORAGE_KEY) || ''
  );
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(true);

  const persistGoogleToken = useCallback((token) => {
    if (token) {
      sessionStorage.setItem(GOOGLE_TOKEN_STORAGE_KEY, token);
      setGoogleAccessToken(token);
    }
  }, []);

  const clearGoogleToken = useCallback(() => {
    sessionStorage.removeItem(GOOGLE_TOKEN_STORAGE_KEY);
    setGoogleAccessToken('');
  }, []);

  // Fetch faculty profile from our faculty table (or fallback to auth metadata)
  const fetchFacultyProfile = useCallback(async (authUser) => {
    const { data, error } = await supabase
      .from('faculty')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (error) {
      console.error('Error fetching faculty profile:', error);
      return null;
    }

    if (data) return data;

    // Fallback if trigger hasn't populated the faculty row yet
    const { data: inserted, error: insertErr } = await supabase
      .from('faculty')
      .upsert(
        {
          id: authUser.id,
          email: authUser.email,
          full_name:
            authUser.user_metadata?.full_name ||
            authUser.user_metadata?.name ||
            '',
        },
        { onConflict: 'id' }
      )
      .select('*')
      .maybeSingle();

    if (insertErr) {
      console.error('Error ensuring faculty profile:', insertErr);
      return null;
    }
    return inserted;
  }, []);

  const handleSession = useCallback(
    async (session) => {
      const currentUser = session?.user ?? null;

      if (!currentUser) {
        setUser(null);
        setFaculty(null);
        setLoading(false);
        return;
      }

      if (!isAllowedFacultyEmail(currentUser.email)) {
        clearGoogleToken();
        try {
          await supabase.auth.signOut();
        } catch (err) {
          console.error('Sign-out after unauthorized email error:', err);
        }
        setUser(null);
        setFaculty(null);
        setAuthError(
          `Access restricted to ${ALLOWED_FACULTY_EMAIL}. Signed out ${currentUser.email || 'unauthorized account'}.`
        );
        setLoading(false);
        return;
      }

      setAuthError('');
      if (session?.provider_token) {
        persistGoogleToken(session.provider_token);
      }

      setUser(currentUser);
      const profile = await fetchFacultyProfile(currentUser);
      setFaculty(profile);
      setLoading(false);
    },
    [clearGoogleToken, fetchFacultyProfile, persistGoogleToken]
  );

  useEffect(() => {
    // Clean up any legacy demo-mode flag
    localStorage.removeItem('attendmate_demo_auth');

    supabase.auth.getSession().then(({ data: { session } }) => {
      handleSession(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      handleSession(session);
    });

    return () => subscription.unsubscribe();
  }, [handleSession]);

  async function signInWithGoogle({ forceConsent = false } = {}) {
    setAuthError('');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + window.location.pathname,
        scopes: GOOGLE_SHEETS_SCOPES,
        queryParams: {
          login_hint: ALLOWED_FACULTY_EMAIL,
          ...(forceConsent ? { prompt: 'consent', access_type: 'offline' } : {}),
        },
      },
    });
    if (error) {
      console.error('Google sign-in error:', error);
      throw error;
    }
  }

  async function signOut() {
    clearGoogleToken();
    setAuthError('');
    try {
      const { error } = await supabase.auth.signOut();
      if (error) console.error('Sign-out error:', error);
    } catch (e) {
      console.error('Sign-out exception:', e);
    }
    setUser(null);
    setFaculty(null);
  }

  async function refreshFaculty() {
    if (user) {
      const profile = await fetchFacultyProfile(user);
      setFaculty(profile);
      return profile;
    }
    return null;
  }

  const value = {
    user,
    faculty,
    loading,
    authError,
    googleAccessToken,
    clearGoogleToken,
    signInWithGoogle,
    reconnectGoogleSheets: () => signInWithGoogle({ forceConsent: true }),
    signOut,
    refreshFaculty,
    isOnboarded: faculty?.onboarded ?? false,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
