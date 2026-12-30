export function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 text-xs text-rose-600 font-medium">
      {message}
    </p>
  );
}
