const TOKEN_KEY = 'serveease_token';

let authToken = localStorage.getItem(TOKEN_KEY) || null;

export function setAuthToken(token) {
  authToken = token;
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

// Another tab may have signed in again since, so a newer saved token is kept
export function dropExpiredToken() {
  if (localStorage.getItem(TOKEN_KEY) === authToken) localStorage.removeItem(TOKEN_KEY);
  authToken = null;
}

export function getAuthToken() {
  return authToken;
}
