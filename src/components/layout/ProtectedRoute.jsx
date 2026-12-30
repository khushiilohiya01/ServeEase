import { Navigate, useLocation, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ErrorState } from '../ui/ErrorState';
import { Skeleton } from '../ui/Skeleton';

export function ProtectedRoute({ children }) {
  const { isAuthenticated, isLoading, sessionCheckFailed, refreshSession } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="container-custom py-16 space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-4 w-96 rounded-md" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated && sessionCheckFailed) {
    return (
      <div className="container-custom py-16">
        <ErrorState
          title="We couldn't check your login"
          description="You haven't been signed out. Check your connection and try again."
          onRetry={refreshSession}
        />
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirectUrl = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirectUrl}`} replace />;
  }

  return children ? children : <Outlet />;
}
