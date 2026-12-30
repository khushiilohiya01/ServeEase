import { useSearchParams } from 'react-router-dom';
import { useApiData } from '../../lib/useApiData';
import { PageHeader } from '../../components/ui/PageHeader';
import { ServiceFilters } from '../../components/services/ServiceFilters';
import { ServiceGrid } from '../../components/services/ServiceGrid';

export function ServicesListPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const queryQ = searchParams.get('q') || '';
  const queryCategory = searchParams.get('category') || 'all';
  const queryRoom = searchParams.get('room') || 'all';
  const querySort = searchParams.get('sort') || 'recommended';

  const params = new URLSearchParams();
  if (queryQ) params.append('q', queryQ);
  if (queryCategory !== 'all') params.append('category', queryCategory);
  if (queryRoom !== 'all') params.append('room', queryRoom);
  params.append('sort', querySort);

  const { data: services, error, isLoading, retry } = useApiData(`/services?${params}`, []);

  const updateSearchParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all' || value === 'recommended') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    // typing a search shouldn't fill the back button with every keystroke
    setSearchParams(next, { replace: key === 'q' });
  };

  const handleReset = () => {
    setSearchParams({});
  };

  return (
    <div className="container-custom py-8 sm:py-12">
      <PageHeader
        title="Find a service"
        description="Electricians, plumbers, cleaners and more, with the price shown before you book."
      />

      <ServiceFilters
        searchQuery={queryQ}
        selectedCategory={queryCategory}
        selectedRoom={queryRoom}
        selectedSort={querySort}
        onSearchChange={(val) => updateSearchParam('q', val)}
        onCategoryChange={(val) => updateSearchParam('category', val)}
        onRoomChange={(val) => updateSearchParam('room', val)}
        onSortChange={(val) => updateSearchParam('sort', val)}
        onReset={handleReset}
        totalResults={services.length}
      />

      {/* keep the old results on screen (dimmed) while new ones load, instead of flashing skeletons */}
      <div className={`transition-opacity duration-300 ${isLoading && services.length > 0 ? 'opacity-50 pointer-events-none' : ''}`}>
        <ServiceGrid
          services={services}
          isLoading={isLoading && services.length === 0}
          error={error && (error.message || 'Failed to fetch services list')}
          onRetry={retry}
          emptyTitle={queryQ ? `No services match "${queryQ}"` : 'No services found'}
          emptyDescription={
            queryQ
              ? 'Try describing the problem in fewer words, like "fan", "leak" or "cleaning", or clear the filters to see everything.'
              : 'Nothing matches these filters yet. Clear them to see every service.'
          }
          onClearFilters={handleReset}
        />
      </div>

      <div className="mt-12 pt-8 border-t border-[#DDE4DB] text-center">
        <p className="text-sm font-semibold text-[#173D32] bg-[#F7F8F4] inline-block px-5 py-2.5 rounded-full border border-[#DDE4DB]/80 shadow-2xs">
          Pay after the job · UPI or cash · Spare parts at MRP · 30-day warranty
        </p>
      </div>
    </div>
  );
}
