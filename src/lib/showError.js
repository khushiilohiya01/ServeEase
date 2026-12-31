import toast from 'react-hot-toast';

// An expired login has already shown its own message, so it isn't shown twice
export function showError(err, fallback) {
  if (!err.isExpiredLogin) toast.error(err.message || fallback);
}
