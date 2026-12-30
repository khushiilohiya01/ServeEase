import { CITIES_CONFIG } from '../data/locationsData';

// Address fields for the area the user chose or let us detect. Reads localStorage
// because AuthContext falls back to Bengaluru when nothing was chosen.
export function getChosenArea() {
  const city = localStorage.getItem('serveease_city') || '';
  return {
    city,
    state: CITIES_CONFIG.find((c) => c.name === city)?.state || '',
    postal_code: (city && localStorage.getItem('serveease_pincode')) || '',
  };
}

// Returns a message naming everything still missing, or null if the address is complete.
export function getAddressError({ line1, city, state, postal_code }) {
  const missing = [];
  if (!line1?.trim()) missing.push('street address');
  if (!city?.trim()) missing.push('city');
  if (!state?.trim()) missing.push('state');
  if (!/^\d{6}$/.test(postal_code?.trim() ?? '')) missing.push('6-digit PIN code');
  return missing.length ? `Please enter: ${missing.join(', ')}` : null;
}
