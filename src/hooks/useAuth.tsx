import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { supabase } from '@/integrations/supabase/client';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string, fullName?: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Deduplicate PKCE code exchanges across React StrictMode double-mounts
const inflightCodeExchanges = new Map<string, Promise<Session | null>>();

function stripOAuthParamsFromUrl() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of ['code', 'state', 'error', 'error_description']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (url.hash && (url.hash.includes('access_token=') || url.hash.includes('refresh_token='))) {
      url.hash = '';
      changed = true;
    }
    if (changed) {
      window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore URL rewrite errors
  }
}

async function resolveOAuthCallbackSession(): Promise<Session | null> {
  if (typeof window === 'undefined') return null;

  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const hashParams = url.hash.startsWith('#') ? new URLSearchParams(url.hash.slice(1)) : null;
  const hashAccessToken = hashParams?.get('access_token');
  const hashRefreshToken = hashParams?.get('refresh_token');

  // Check if Supabase auto-detection already hydrated the session
  const { data: initialData } = await supabase.auth.getSession();
  if (initialData?.session) {
    if (code || hashAccessToken) stripOAuthParamsFromUrl();
    return initialData.session;
  }

  // Handle PKCE ?code= callback explicitly before any route guard runs
  if (code) {
    let exchangePromise = inflightCodeExchanges.get(code);
    if (!exchangePromise) {
      exchangePromise = (async () => {
        try {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            console.warn('[Auth] PKCE code exchange warning:', error.message);
            const { data: retryData } = await supabase.auth.getSession();
            return retryData?.session ?? null;
          }
          return data?.session ?? null;
        } finally {
          stripOAuthParamsFromUrl();
        }
      })();
      inflightCodeExchanges.set(code, exchangePromise);
    }
    return await exchangePromise;
  }

  // Handle implicit #access_token= hash callback explicitly before any route guard runs
  if (hashAccessToken && hashRefreshToken) {
    try {
      const { data, error } = await supabase.auth.setSession({
        access_token: hashAccessToken,
        refresh_token: hashRefreshToken,
      });
      stripOAuthParamsFromUrl();
      if (!error && data?.session) return data.session;
    } catch (err) {
      console.warn('[Auth] Hash token session warning:', err);
      stripOAuthParamsFromUrl();
    }
  }

  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    let initialResolved = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!mounted) return;
        if (event === 'TOKEN_REFRESHED') {
          console.log('[Auth] Token refreshed successfully');
        }
        if (event === 'SIGNED_OUT') {
          console.log('[Auth] User signed out');
          setSession(null);
          setUser(null);
          setLoading(false);
          return;
        }
        if (nextSession) {
          setSession(nextSession);
          setUser(nextSession.user ?? null);
          setLoading(false);
        } else if (initialResolved) {
          setSession(null);
          setUser(null);
          setLoading(false);
        }
      }
    );

    (async () => {
      try {
        let resolvedSession = await resolveOAuthCallbackSession();

        if (!resolvedSession) {
          const { data: { session: existingSession } } = await supabase.auth.getSession();
          resolvedSession = existingSession;
        }

        if (resolvedSession) {
          const expiresAt = resolvedSession.expires_at;
          const now = Math.floor(Date.now() / 1000);
          if (expiresAt && expiresAt - now < 60) {
            console.log('[Auth] Token expired or expiring, refreshing...');
            const { data: refreshData } = await supabase.auth.refreshSession();
            if (refreshData?.session) {
              resolvedSession = refreshData.session;
            }
          }
        }

        if (!mounted) return;
        initialResolved = true;
        setSession(resolvedSession);
        setUser(resolvedSession?.user ?? null);
        setLoading(false);
      } catch (err) {
        console.warn('[Auth] Session initialization error:', err);
        if (!mounted) return;
        initialResolved = true;
        setLoading(false);
      }
    })();

    // Native Capacitor deep-link OAuth callback (com.averia.ai://login-callback)
    let appUrlListener: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener('appUrlOpen', async (event) => {
        const rawUrl = event?.url || '';
        if (!rawUrl.startsWith('com.averia.ai://login-callback')) return;

        try {
          await Browser.close();
        } catch {
          // ignore if browser already closed
        }

        try {
          const parsed = new URL(rawUrl);
          const hashStr = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : '';
          const hashParams = new URLSearchParams(hashStr);
          const accessToken = hashParams.get('access_token') || parsed.searchParams.get('access_token');
          const refreshToken = hashParams.get('refresh_token') || parsed.searchParams.get('refresh_token');
          const code = parsed.searchParams.get('code');

          if (accessToken && refreshToken) {
            const { data, error } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (!error && data?.session && mounted) {
              setSession(data.session);
              setUser(data.session.user ?? null);
              setLoading(false);
            } else if (error) {
              console.warn('[Auth] Native setSession error:', error.message);
            }
          } else if (code) {
            const { data, error } = await supabase.auth.exchangeCodeForSession(code);
            if (!error && data?.session && mounted) {
              setSession(data.session);
              setUser(data.session.user ?? null);
              setLoading(false);
            } else if (error) {
              console.warn('[Auth] Native PKCE exchange error:', error.message);
            }
          }
        } catch (err) {
          console.warn('[Auth] Native deep-link parse error:', err);
        }
      }).then((handle) => {
        if (!mounted) {
          void handle.remove();
        } else {
          appUrlListener = handle;
        }
      });
    }

    return () => {
      mounted = false;
      subscription.unsubscribe();
      if (appUrlListener) {
        void appUrlListener.remove();
      }
    };
  }, []);

  const signUp = async (email: string, password: string, fullName?: string) => {
    const redirectUrl = `${window.location.origin}/`;

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName,
        },
      },
    });
    return { error: error as Error | null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
