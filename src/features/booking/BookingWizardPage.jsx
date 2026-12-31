import { useState } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Plus,
  Compass,
  ArrowRight,
  ArrowLeft,
  Check,
} from 'lucide-react';
import { apiRequest } from '../../lib/apiClient';
import { useApiData } from '../../lib/useApiData';
import { getAddressError, getChosenArea } from '../../lib/address';
import { TIME_SLOTS } from '../../lib/constants';
import { normalizeBhk, normalizeQuantity } from '../../data/servicesData';
import { firstOpenSlot, slotToISO } from '../../lib/dates';
import { getSlotError } from '../../lib/slots';
import { BookingStepper } from '../../components/booking/BookingStepper';
import { DateSlotPicker } from '../../components/booking/DateSlotPicker';
import { PriceSummary } from '../../components/booking/PriceSummary';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Textarea } from '../../components/ui/Textarea';
import { Skeleton } from '../../components/ui/Skeleton';
import toast from 'react-hot-toast';
import { showError } from '../../lib/showError';
import { ServiceSpotIllustration } from '../../components/illustrations/ServiceSpotIllustration';
import { stepSlide } from '../../lib/motion';
import { LocationNotice } from '../../components/location/LocationNotice';
import { describeGeoError, getCurrentCoords, reverseGeocode } from '../../lib/geolocation';

export function BookingWizardPage() {
  const { serviceId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const serviceLoad = useApiData(`/services/${serviceId}`);
  const addressesLoad = useApiData('/addresses', []);
  const service = serviceLoad.data;
  const addresses = addressesLoad.data;
  const [isSubmitting, setIsSubmitting] = useState(false);
  // the same for every try, so trying again can't book twice
  const [requestId] = useState(() => crypto.randomUUID());

  const [currentStep, setCurrentStep] = useState(1);
  const [prevStep, setPrevStep] = useState(1);
  const [stepDirection, setStepDirection] = useState(1);

  if (currentStep !== prevStep) {
    setStepDirection(currentStep > prevStep ? 1 : -1);
    setPrevStep(currentStep);
  }

  const [initialSlot] = useState(() => firstOpenSlot(TIME_SLOTS));
  const [selectedDate, setSelectedDate] = useState(initialSlot.date);
  const [selectedSlot, setSelectedSlot] = useState(initialSlot.slot);
  const [chosenAddressId, setChosenAddressId] = useState(null);
  const [notes, setNotes] = useState('');

  const [isFormOpened, setIsFormOpened] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [newAddress, setNewAddress] = useState(() => ({
    label: 'Home',
    line1: '',
    line2: '',
    ...getChosenArea(),
    country: 'India',
  }));

  const defaultAddress = addresses.find((a) => a.is_default) || addresses[0];
  const selectedAddressId = chosenAddressId ?? defaultAddress?.id;
  // the form also opens by itself when there is no saved address to pick
  const isAddingNewAddress =
    isFormOpened || (!addressesLoad.isLoading && !addressesLoad.error && addresses.length === 0);

  const handleUseCurrentLocation = async () => {
    setIsLocating(true);
    try {
      const coords = await getCurrentCoords();
      const place = await reverseGeocode(coords).catch(() => null);
      if (place) {
        setNewAddress((prev) => ({
          ...prev,
          line1: place.line1,
          line2: place.line2,
          city: place.city || prev.city,
          state: place.state || prev.state,
          postal_code: place.postal_code || prev.postal_code,
        }));
        toast.success('Address filled from your location. Add your flat or house number.');
      } else {
        toast.error('Found you, but could not look up the address. Please type it in.');
      }
      setIsFormOpened(true);
    } catch (err) {
      toast.error(describeGeoError(err));
    } finally {
      setIsLocating(false);
    }
  };

  const handleSaveNewAddress = async () => {
    const addressError = getAddressError(newAddress);
    if (addressError) {
      toast.error(addressError);
      return;
    }

    try {
      const res = await apiRequest('/addresses', {
        method: 'POST',
        body: JSON.stringify(newAddress),
      });
      const created = res?.data;
      addressesLoad.setData((prev) => [...prev, created]);
      setChosenAddressId(created.id);
      setIsFormOpened(false);
      toast.success('Address saved to your address book!');
    } catch (err) {
      showError(err, 'Could not save address');
    }
  };

  // the URL can be edited by hand, so only use a size and quantity the service has
  const bhk = normalizeBhk(service?.pricing, searchParams.get('size'));
  const quantity = normalizeQuantity(service?.pricing, searchParams.get('quantity'));

  // while the new address form is open, that's the address being booked
  const currentSelectedAddress = isAddingNewAddress
    ? newAddress.line1.trim() && newAddress
    : addresses.find((a) => a.id === selectedAddressId);

  const handleNextStep = () => {
    if (currentStep === 1) {
      if (!selectedDate || !selectedSlot) {
        toast.error('Please pick a date and time slot.');
        return;
      }
      const slotError = getSlotError(slotToISO(selectedDate, selectedSlot));
      if (slotError) {
        toast.error(slotError);
        return;
      }
      setCurrentStep(2);
    } else if (currentStep === 2) {
      if (!selectedAddressId && !isAddingNewAddress) {
        toast.error('Please choose or enter a service address.');
        return;
      }
      const addressError = isAddingNewAddress && getAddressError(newAddress);
      if (addressError) {
        toast.error(addressError);
        return;
      }
      setCurrentStep(3);
    }
  };

  const handleCreateBooking = async () => {
    setIsSubmitting(true);
    try {
      const payload = {
        request_id: requestId,
        service_id: service.id,
        bhk,
        quantity,
        ...(isAddingNewAddress ? { custom_address: newAddress } : { address_id: selectedAddressId }),
        scheduled_at: slotToISO(selectedDate, selectedSlot),
        notes,
        payment_method: 'online', // the next page can still change it to pay after service
      };

      const res = await apiRequest('/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const createdBooking = res?.data;
      toast.success('Booking initialized! Proceeding to payment...');
      // replaced, so going back can't reach the filled-in form and book twice
      navigate(`/checkout/${createdBooking.id}`, { replace: true });
    } catch (err) {
      showError(err, 'Failed to create booking.');
      setIsSubmitting(false);
    }
  };

  if (serviceLoad.isLoading) {
    return (
      <div className="container-custom py-12 space-y-8">
        <Skeleton className="h-10 w-96 mx-auto rounded-xl" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <Skeleton className="h-64 rounded-2xl" />
          </div>
          <div>
            <Skeleton className="h-80 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (serviceLoad.error && serviceLoad.error.status !== 404) {
    return (
      <div className="container-custom py-16">
        <ErrorState
          title="We couldn't load this service"
          description="Check your connection and try again."
          onRetry={serviceLoad.retry}
        />
      </div>
    );
  }

  if (!service) {
    return (
      <div className="container-custom py-16 text-center">
        <p className="text-neutral-500">Service not found.</p>
        <Link to="/services" className="text-[#173D32] text-xs font-bold mt-2 inline-block">
          Explore Services
        </Link>
      </div>
    );
  }

  return (
    <div className="container-custom py-8 sm:py-12">
      <BookingStepper
        currentStep={currentStep}
        steps={['Select Time', 'Address & Notes', 'Review & Confirm']}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        <div className="lg:col-span-2 space-y-6 overflow-x-clip">
          <AnimatePresence mode="wait" custom={stepDirection} initial={false}>
            <motion.div
              key={currentStep}
              custom={stepDirection}
              variants={stepSlide}
              initial="enter"
              animate="center"
              exit="exit"
            >
              {currentStep === 1 && (
                <Card className="border-neutral-200/90 shadow-sm">
                  <CardContent className="p-6 sm:p-8 space-y-6">
                    <div>
                      <h2 className="text-lg font-bold text-neutral-900">
                        Step 1: Pick a date and time
                      </h2>
                      <p className="text-xs text-neutral-500 mt-1">
                        Choose when you'd like the technician to come.
                      </p>
                    </div>

                    <DateSlotPicker
                      selectedDate={selectedDate}
                      onDateChange={setSelectedDate}
                      selectedSlot={selectedSlot}
                      onSlotChange={setSelectedSlot}
                    />

                    <div className="pt-4 border-t border-neutral-100 flex justify-end">
                      <Button
                        variant="primary"
                        size="md"
                        onClick={handleNextStep}
                        icon={ArrowRight}
                        iconPosition="right"
                      >
                        Continue to Address
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              {currentStep === 2 && (
                <Card className="border-neutral-200/90 shadow-sm">
                  <CardContent className="p-6 sm:p-8 space-y-6">
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold text-neutral-900">
                          Step 2: Address and notes
                        </h2>
                        <p className="text-xs text-neutral-500 mt-1">
                          Where should the technician come?
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleUseCurrentLocation}
                          isLoading={isLocating}
                          icon={Compass}
                        >
                          Use My Location
                        </Button>
                        {!isAddingNewAddress && !addressesLoad.isLoading && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setIsFormOpened(true)}
                            icon={Plus}
                          >
                            New Address
                          </Button>
                        )}
                      </div>
                      <LocationNotice className="sm:basis-full sm:text-right" />
                    </div>

                    {addressesLoad.error && (
                      <ErrorState
                        title="We couldn't load your addresses"
                        description="Check your connection and try again. You can still add a new address."
                        onRetry={addressesLoad.retry}
                      />
                    )}

                    {addressesLoad.isLoading && <Skeleton className="h-20 rounded-xl" />}

                    {!addressesLoad.isLoading && !isAddingNewAddress && addresses.length > 0 && (
                      <fieldset className="min-w-0 space-y-3">
                        <legend className="block text-xs font-semibold uppercase tracking-wider text-neutral-700">
                          Saved Addresses
                        </legend>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {addresses.map((addr) => {
                            const isSelected = selectedAddressId === addr.id;
                            return (
                              <label
                                key={addr.id}
                                className={`block p-4 rounded-xl border transition-all cursor-pointer relative has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#173D32] ${
                                  isSelected
                                    ? 'border-teal-700 bg-teal-50/30 ring-2 ring-teal-700/20'
                                    : 'border-neutral-200 bg-white hover:border-neutral-300'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="address"
                                  checked={isSelected}
                                  onChange={() => setChosenAddressId(addr.id)}
                                  className="sr-only"
                                />
                                <span className="flex items-start justify-between">
                                  <span className="text-xs font-bold text-neutral-900">
                                    {addr.label}
                                  </span>
                                  {isSelected && (
                                    <span className="w-5 h-5 rounded-full bg-teal-700 text-white flex items-center justify-center">
                                      <Check className="w-3 h-3" />
                                    </span>
                                  )}
                                </span>
                                <span className="text-xs text-neutral-600 mt-1 line-clamp-1">{addr.line1}</span>
                                <span className="block text-[11px] text-neutral-400">
                                  {addr.city}, {addr.state} {addr.postal_code}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                    )}

                    {!addressesLoad.isLoading && isAddingNewAddress && (
                      <div className="bg-neutral-50 p-5 rounded-2xl border border-neutral-200 space-y-4">
                        <div className="flex justify-between items-center">
                          <h3 className="text-xs font-bold text-neutral-900 uppercase tracking-wider">
                            Enter Address Details
                          </h3>
                          {(addresses.length > 0 || addressesLoad.error) && (
                            <button
                              type="button"
                              onClick={() => setIsFormOpened(false)}
                              className="text-xs text-teal-700 font-semibold"
                            >
                              Cancel / Use Saved
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <Input
                            label="Address Label"
                            placeholder="e.g. Home, Vacation Villa"
                            value={newAddress.label}
                            onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                          />
                          <Input
                            label="Street Line 1"
                            placeholder="123 Maple Street"
                            value={newAddress.line1}
                            onChange={(e) => setNewAddress({ ...newAddress, line1: e.target.value })}
                            required
                          />
                          <Input
                            label="Unit / Suite / Apt (Optional)"
                            placeholder="Apt 4B"
                            value={newAddress.line2}
                            onChange={(e) => setNewAddress({ ...newAddress, line2: e.target.value })}
                          />
                          <Input
                            label="City"
                            placeholder="Bengaluru"
                            value={newAddress.city}
                            onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                            required
                          />
                          <Input
                            label="State"
                            placeholder="Karnataka"
                            value={newAddress.state}
                            onChange={(e) => setNewAddress({ ...newAddress, state: e.target.value })}
                            required
                          />
                          <Input
                            label="PIN Code"
                            placeholder="560103"
                            value={newAddress.postal_code}
                            onChange={(e) => setNewAddress({ ...newAddress, postal_code: e.target.value })}
                            required
                          />
                        </div>

                        <Button variant="secondary" size="sm" onClick={handleSaveNewAddress}>
                          Save Address to Bookings
                        </Button>
                      </div>
                    )}

                    <div className="pt-2">
                      <Textarea
                        label="Notes for the technician (optional)"
                        placeholder="Parking, gate code, pets, or anything they should know about the problem"
                        rows={3}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </div>

                    <div className="pt-4 border-t border-neutral-100 flex items-center justify-between">
                      <Button
                        variant="ghost"
                        size="md"
                        onClick={() => setCurrentStep(1)}
                        icon={ArrowLeft}
                      >
                        Back to Schedule
                      </Button>
                      <Button
                        variant="primary"
                        size="md"
                        onClick={handleNextStep}
                        icon={ArrowRight}
                        iconPosition="right"
                      >
                        Review Booking
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              {currentStep === 3 && (
                <Card className="border-neutral-200/90 shadow-sm">
                  <CardContent className="p-6 sm:p-8 space-y-6">
                    <div>
                      <h2 className="text-lg font-bold text-neutral-900">
                        Step 3: Check and confirm
                      </h2>
                      <p className="text-xs text-neutral-500 mt-1">
                        Have a quick look before you go to payment.
                      </p>
                    </div>

                    <div className="space-y-4">
                      <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-200/80 flex items-start gap-4">
                        <ServiceSpotIllustration
                          serviceId={service.id}
                          category={service.category}
                          aspect="aspect-square"
                          className="w-16 h-16 shrink-0"
                        />
                        <div>
                          <h3 className="text-sm font-bold text-neutral-900">{service.name}</h3>
                          <p className="text-xs text-neutral-500 mt-0.5">{service.description}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="p-4 rounded-xl border border-neutral-200 bg-white space-y-1">
                          <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider block">
                            Schedule
                          </span>
                          <p className="text-sm font-bold text-neutral-800">{selectedDate}</p>
                          <p className="text-xs text-teal-700 font-semibold">{selectedSlot}</p>
                        </div>

                        <div className="p-4 rounded-xl border border-neutral-200 bg-white space-y-1">
                          <span className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider block">
                            Service Address
                          </span>
                          {currentSelectedAddress ? (
                            <>
                              <p className="text-sm font-bold text-neutral-800">
                                {currentSelectedAddress.label}: {currentSelectedAddress.line1}
                              </p>
                              <p className="text-xs text-neutral-500">
                                {currentSelectedAddress.city}, {currentSelectedAddress.state}{' '}
                                {currentSelectedAddress.postal_code}
                              </p>
                            </>
                          ) : (
                            <p className="text-xs text-rose-500">No address selected</p>
                          )}
                        </div>
                      </div>

                      {notes && (
                        <div className="p-4 rounded-xl border border-neutral-200 bg-white text-xs">
                          <span className="font-bold text-neutral-500 uppercase tracking-wider block mb-1">
                            Instructions / Notes:
                          </span>
                          <p className="text-neutral-700">{notes}</p>
                        </div>
                      )}
                    </div>

                    <div className="pt-4 border-t border-neutral-100 flex items-center justify-between">
                      <Button
                        variant="ghost"
                        size="md"
                        onClick={() => setCurrentStep(2)}
                        icon={ArrowLeft}
                      >
                        Back to Address
                      </Button>

                      <Button
                        variant="primary"
                        size="lg"
                        onClick={handleCreateBooking}
                        isLoading={isSubmitting}
                        icon={ArrowRight}
                        iconPosition="right"
                      >
                        Proceed to Checkout
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <div>
          <PriceSummary
            service={service}
            bhk={bhk}
            quantity={quantity}
            scheduledDate={selectedDate}
            scheduledSlot={selectedSlot}
            address={currentSelectedAddress}
          />
        </div>
      </div>
    </div>
  );
}
