// Returns a message naming everything still missing, or null if the address is complete.
export function getAddressError({ line1, city, state, postal_code }) {
  const missing = [];
  if (!line1?.trim()) missing.push('street address');
  if (!city?.trim()) missing.push('city');
  if (!state?.trim()) missing.push('state');
  if (!/^\d{6}$/.test(postal_code?.trim() ?? '')) missing.push('6-digit PIN code');
  return missing.length ? `Please enter: ${missing.join(', ')}` : null;
}
