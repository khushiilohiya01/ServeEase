// goes next to every button that uses the visitor's location
export function LocationNotice({ className = '' }) {
  return (
    <p className={`text-[11px] text-[#66716A] ${className}`}>
      Using your location sends your coordinates to OpenStreetMap to find the address.
    </p>
  );
}
