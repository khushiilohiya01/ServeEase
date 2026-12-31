import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { apiRequest, setExpiredLoginHandler } from '../lib/apiClient';
import { setAuthToken, getAuthToken } from '../lib/authToken';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(getAuthToken());
  const [isLoading, setIsLoading] = useState(true);
  // true when we have a token but could not reach the server to check it
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);

  // On a page that needs a login, ProtectedRoute then goes to the login page and back
  useEffect(() => {
    setExpiredLoginHandler(() => {
      setToken(null);
      setUser(null);
      toast.error('Your login has expired. Please sign in again.');
    });
  }, []);

  const checkSession = useCallback(async () => {
    setSessionCheckFailed(false);
    const existingToken = getAuthToken();
    if (!existingToken) {
      setUser(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const { data } = await apiRequest('/auth/me');
      if (getAuthToken() === existingToken) setUser(data);
    } catch (err) {
      // logged out or in again since, so this answer no longer matters
      if (getAuthToken() !== existingToken) return;
      // only a 401 means the login is no longer valid
      if (err.status === 401) {
        setAuthToken(null);
        setToken(null);
        setUser(null);
      } else {
        console.warn('Could not check the session:', err.message);
        setSessionCheckFailed(true);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isCurrent = true;
    const init = async () => {
      await Promise.resolve();
      if (isCurrent) {
        checkSession();
      }
    };
    init();
    return () => {
      isCurrent = false;
    };
  }, [checkSession]);

  const login = async ({ email, password }) => {
    const { data } = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    setAuthToken(data.token);
    setToken(data.token);
    setUser(data.user);
    setSessionCheckFailed(false);
    return data.user;
  };

  const register = async ({ full_name, email, password, phone }) => {
    const { data } = await apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ full_name, email, password, phone }),
    });

    return data;
  };

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // clear local state anyway
    } finally {
      setAuthToken(null);
      setToken(null);
      setUser(null);
    }
  };

  const updateProfile = async ({ full_name, phone }) => {
    const { data } = await apiRequest('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ full_name, phone }),
    });
    setUser(data);
  };

  const [authModalState, setAuthModalState] = useState({ isOpen: false, mode: 'signin' });
  const [selectedCity, setSelectedCityState] = useState(() => {
    return localStorage.getItem('serveease_city') || 'Bengaluru';
  });
  const [selectedLocality, setSelectedLocalityState] = useState(() => {
    return localStorage.getItem('serveease_locality') || 'Koramangala';
  });
  const [selectedPincode, setSelectedPincodeState] = useState(() => {
    return localStorage.getItem('serveease_pincode') || '560034';
  });

  const setSelectedCity = (city) => {
    setSelectedCityState(city);
    try {
      localStorage.setItem('serveease_city', city);
    } catch {
      // ignore
    }
  };

  const setSelectedLocality = (locality) => {
    setSelectedLocalityState(locality);
    try {
      localStorage.setItem('serveease_locality', locality);
    } catch {
      // ignore
    }
  };

  const setSelectedLocation = ({ city, locality, pincode }) => {
    if (city) {
      setSelectedCityState(city);
      try {
        localStorage.setItem('serveease_city', city);
      } catch {
        // ignore
      }
    }
    if (locality) {
      setSelectedLocalityState(locality);
      try {
        localStorage.setItem('serveease_locality', locality);
      } catch {
        // ignore
      }
    }
    if (pincode) {
      setSelectedPincodeState(pincode);
      try {
        localStorage.setItem('serveease_pincode', pincode);
      } catch {
        // ignore
      }
    }
  };

  const openAuthModal = (mode = 'signin') => {
    setAuthModalState({ isOpen: true, mode });
  };

  const closeAuthModal = () => {
    setAuthModalState((prev) => ({ ...prev, isOpen: false }));
  };

  const setAuthModalMode = (mode) => {
    setAuthModalState((prev) => ({ ...prev, mode }));
  };

  const value = {
    user,
    token,
    isAuthenticated: Boolean(user),
    isLoading,
    sessionCheckFailed,
    login,
    register,
    logout,
    updateProfile,
    refreshSession: checkSession,
    authModalState,
    openAuthModal,
    closeAuthModal,
    setAuthModalMode,
    selectedCity,
    setSelectedCity,
    selectedLocality,
    setSelectedLocality,
    selectedPincode,
    setSelectedLocation,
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
