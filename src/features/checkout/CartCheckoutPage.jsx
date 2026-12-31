import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  MapPin,
  Clock,
  ShieldCheck,
  CreditCard,
  Banknote,
  Plus,
  Check,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { apiRequest } from '../../lib/apiClient';
import { useApiData } from '../../lib/useApiData';
import { getAddressError, getChosenArea } from '../../lib/address';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { Input } from '../../components/ui/Input';
import { Skeleton } from '../../components/ui/Skeleton';
import { TIME_SLOTS, PAYMENT_PROMISE, GUARANTEE_PROMISE } from '../../lib/constants';
import { formatCurrency } from '../../lib/formatters';
import { canPayOnline } from '../../lib/payments';
import { formatSelection } from '../../data/servicesData';
import { SlotTimeNote } from '../../components/booking/SlotTimeNote';
import { firstOpenSlot, slotToISO, toDateKey } from '../../lib/dates';
import { getSlotError, lastBookableDay } from '../../lib/slots';
import toast from 'react-hot-toast';
import { showError } from '../../lib/showError';

export function CartCheckoutPage() {
  const { items, subtotal, tax, platformFee, total, clearCart } = useCart();
  const navigate = useNavigate();

  const { data: addresses, error, isLoading, retry, setData: setAddresses } = useApiData('/addresses', []);
  const [chosenAddressId, setChosenAddressId] = useState(null);
  const [initialSlot] = useState(() => firstOpenSlot(TIME_SLOTS));
  const [selectedDate, setSelectedDate] = useState(initialSlot.date);
  const [selectedSlot, setSelectedSlot] = useState(initialSlot.slot);
  const [chosenOption, setChosenOption] = useState('pay_after');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // the same for every try, so trying again can't book twice
  const [requestId] = useState(() => crypto.randomUUID());
  const [isFormOpened, setIsFormOpened] = useState(false);
  const [newAddress, setNewAddress] = useState(() => ({
    label: 'Home',
    line1: '',
    ...getChosenArea(),
  }));

  const offerOnline = canPayOnline(total);
  const paymentOption = offerOnline ? chosenOption : 'pay_after';

  const defaultAddress = addresses.find((a) => a.is_default) || addresses[0];
  const selectedAddressId = chosenAddressId ?? defaultAddress?.id;
  // the form also opens by itself when there is no saved address to pick
  const isAddingAddress = isFormOpened || (!isLoading && !error && addresses.length === 0);

  if (items.length === 0) {
    return (
      <div className="container-custom py-16 text-center">
        <h2 className="text-xl font-bold text-neutral-900">Your cart is currently empty</h2>
        <p className="text-xs text-neutral-500 mt-1">Add services before proceeding to checkout.</p>
        <Link to="/services" className="inline-block mt-4">
          <Button variant="primary" size="md">Browse Services</Button>
        </Link>
      </div>
    );
  }

  const handleAddNewAddress = async (e) => {
    e.preventDefault();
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
      const created = res.data;
      setAddresses((prev) => [created, ...prev]);
      setChosenAddressId(created.id);
      setIsFormOpened(false);
      toast.success('Address added successfully');
    } catch (err) {
      showError(err, 'Failed to save address');
    }
  };

  const handleConfirmBooking = async () => {
    if (!selectedAddressId || isAddingAddress) {
      toast.error(isAddingAddress ? 'Please save the new address first' : 'Please select or add a service address');
      return;
    }
    const slotError = getSlotError(slotToISO(selectedDate, selectedSlot));
    if (slotError) {
      toast.error(slotError);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await apiRequest('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          request_id: requestId,
          cart_items: items.map(({ serviceId, bhk, quantity }) => ({ serviceId, bhk, quantity })),
          address_id: selectedAddressId,
          scheduled_at: slotToISO(selectedDate, selectedSlot),
          notes,
          payment_method: paymentOption === 'pay_after' ? 'pay_after_service' : 'online',
        }),
      });

      const booking = res.data;
      clearCart();
      if (paymentOption === 'online_payment') {
        navigate(`/checkout/${booking.id}`, { replace: true });
      } else {
        toast.success('Booking confirmed. Pay after the job is done.');
        navigate(`/booking-success/${booking.id}`, { replace: true });
      }
    } catch (err) {
      showError(err, 'Failed to place booking. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="container-custom py-10 sm:py-16">
      <div className="mb-8">
        <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900 tracking-tight">
          Complete Your Booking
        </h1>
        <p className="text-xs sm:text-sm text-neutral-500 mt-1">
          Pick a time, an address and how you'd like to pay.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          <Card className="p-6 bg-white border-[#DDE3DA]">
            <div className="flex items-center justify-between mb-4 pb-2 border-b border-[#DDE3DA]/60">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#173D32]" />
                <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wide">
                  1. Service Address
                </h2>
              </div>
              {!isAddingAddress && !isLoading && (
                <button
                  type="button"
                  onClick={() => setIsFormOpened(true)}
                  className="text-xs text-[#173D32] hover:text-[#245544] font-semibold cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add New</span>
                </button>
              )}
            </div>

            {error && (
              <ErrorState
                title="We couldn't load your addresses"
                description="Check your connection and try again. You can still add a new address."
                onRetry={retry}
                className="mb-4"
              />
            )}

            {isLoading ? (
              <Skeleton className="h-20 rounded-xl" />
            ) : isAddingAddress ? (
              <form onSubmit={handleAddNewAddress} className="space-y-3" noValidate>
                <Input
                  label="Street Address / Flat No."
                  placeholder="e.g. #402, Palm Heights, 12th Main Road"
                  value={newAddress.line1}
                  onChange={(e) => setNewAddress({ ...newAddress, line1: e.target.value })}
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="City"
                    value={newAddress.city}
                    onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                    required
                  />
                  <Input
                    label="State"
                    value={newAddress.state}
                    onChange={(e) => setNewAddress({ ...newAddress, state: e.target.value })}
                    required
                  />
                  <Input
                    label="Pincode"
                    value={newAddress.postal_code}
                    onChange={(e) => setNewAddress({ ...newAddress, postal_code: e.target.value })}
                    required
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  {(addresses.length > 0 || error) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsFormOpened(false)}
                    >
                      Cancel
                    </Button>
                  )}
                  <Button variant="primary" size="sm" type="submit">
                    Save Address
                  </Button>
                </div>
              </form>
            ) : (
              <fieldset className="min-w-0 space-y-2">
                <legend className="sr-only">Saved Addresses</legend>
                {addresses.map((addr) => (
                  <label
                    key={addr.id}
                    className={`block p-3.5 rounded-xl border transition-all cursor-pointer ${
                      selectedAddressId === addr.id
                        ? 'border-[#173D32] bg-[#E8EBE2]/30 ring-1 ring-[#173D32]/20'
                        : 'border-[#DDE3DA] hover:border-[#173D32]/40'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="address"
                          checked={selectedAddressId === addr.id}
                          onChange={() => setChosenAddressId(addr.id)}
                          className="text-[#173D32] focus:ring-[#173D32] cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-bold text-neutral-900 block">
                            {addr.label || 'Home'}
                          </span>
                          <span className="text-xs text-[#66716A] block mt-0.5">
                            {addr.line1}, {addr.city} - {addr.postal_code}
                          </span>
                        </div>
                      </div>
                      {selectedAddressId === addr.id && (
                        <Check className="w-4 h-4 text-[#173D32]" />
                      )}
                    </div>
                  </label>
                ))}
              </fieldset>
            )}
          </Card>

          <Card className="p-6 bg-white border-[#DDE3DA]">
            <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[#DDE3DA]/60">
              <Clock className="w-4 h-4 text-[#173D32]" />
              <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wide">
                2. Arrival Slot (2-Hour Window)
              </h2>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1.5">
                  Service Date
                </label>
                <input
                  type="date"
                  min={toDateKey()}
                  max={lastBookableDay()}
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full sm:w-64 rounded-xl border border-[#DDE3DA] bg-white px-3.5 py-2 text-xs sm:text-sm text-neutral-900 focus:outline-hidden focus:border-[#173D32]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 uppercase mb-2">
                  Select Arrival Window
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {TIME_SLOTS.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      disabled={Boolean(getSlotError(slotToISO(selectedDate, slot)))}
                      onClick={() => setSelectedSlot(slot)}
                      className={`p-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through ${
                        selectedSlot === slot
                          ? 'border-[#173D32] bg-[#E8EBE2] text-[#173D32]'
                          : 'border-[#DDE3DA] bg-white text-neutral-700 hover:border-[#173D32]/40'
                      }`}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
                <SlotTimeNote />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">
                  Notes for the technician (optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Ring doorbell, lift is on the left side..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#DDE3DA] bg-white p-3 text-xs text-neutral-900 placeholder:text-neutral-400 focus:outline-hidden focus:border-[#173D32]"
                />
              </div>
            </div>
          </Card>

          <Card className="p-6 bg-white border-[#DDE3DA]">
            <div className="flex items-center gap-2 mb-4 pb-2 border-b border-[#DDE3DA]/60">
              <CreditCard className="w-4 h-4 text-[#173D32]" />
              <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wide">
                3. Payment Method
              </h2>
            </div>

            <fieldset className="min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <legend className="sr-only">Payment method</legend>
              <label
                className={`relative p-4 rounded-2xl border text-left flex items-start gap-3 transition-all cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#173D32] ${
                  paymentOption === 'pay_after'
                    ? 'border-[#173D32] bg-[#E8EBE2]/40 ring-1 ring-[#173D32]/20'
                    : 'border-[#DDE3DA] hover:border-[#173D32]/40'
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  checked={paymentOption === 'pay_after'}
                  onChange={() => setChosenOption('pay_after')}
                  className="sr-only"
                />
                <Banknote className="w-5 h-5 text-[#173D32] shrink-0 mt-0.5" />
                <span>
                  <span className="block text-xs font-bold text-neutral-900">Pay After Service</span>
                  <span className="block text-[11px] text-neutral-500 mt-0.5">
                    Check the work first, then pay by cash, UPI or card.
                  </span>
                </span>
              </label>

              {offerOnline && (
                <label
                  className={`relative p-4 rounded-2xl border text-left flex items-start gap-3 transition-all cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#173D32] ${
                    paymentOption === 'online_payment'
                      ? 'border-[#173D32] bg-[#E8EBE2]/40 ring-1 ring-[#173D32]/20'
                      : 'border-[#DDE3DA] hover:border-[#173D32]/40'
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    checked={paymentOption === 'online_payment'}
                    onChange={() => setChosenOption('online_payment')}
                    className="sr-only"
                  />
                  <CreditCard className="w-5 h-5 text-[#173D32] shrink-0 mt-0.5" />
                  <span>
                    <span className="block text-xs font-bold text-neutral-900">Online Payment / UPI</span>
                    <span className="block text-[11px] text-neutral-500 mt-0.5">
                      This is a demo payment. No real money will be charged.
                    </span>
                  </span>
                </label>
              )}
            </fieldset>
          </Card>
        </div>

        <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-[#DDE3DA] shadow-sm space-y-5">
          <div className="flex items-center justify-between border-b border-[#DDE3DA]/60 pb-3">
            <h2 className="text-base font-bold text-neutral-900">
              Booking Summary ({items.length} Service{items.length > 1 ? 's' : ''})
            </h2>
            <span className="text-[10px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded-full bg-[#E8EBE2] text-[#173D32]">
              Demo Mode
            </span>
          </div>

          <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
            {items.map((i) => {
              const selection = formatSelection(i.pricing, i.bhk, i.quantity);
              return (
                <div key={i.cartItemId} className="flex justify-between items-start text-xs pb-2 border-b border-neutral-50">
                  <div>
                    <p className="font-bold text-neutral-900">{i.name}</p>
                    {selection && (
                      <span className="text-[10px] text-[#173D32] font-semibold bg-[#E8EBE2] px-1.5 py-0.5 rounded">
                        {selection}
                      </span>
                    )}
                  </div>
                  <span className="font-semibold text-neutral-900">
                    {formatCurrency(i.price)}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="space-y-2 text-xs text-neutral-600 pt-2 border-t border-[#DDE3DA]/60">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="font-semibold text-neutral-900">{formatCurrency(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>GST & Taxes (5%)</span>
              <span className="font-semibold text-neutral-900">{formatCurrency(tax)}</span>
            </div>
            <div className="flex justify-between">
              <span>Platform fee</span>
              <span className="font-semibold text-neutral-900">{formatCurrency(platformFee)}</span>
            </div>
            <div className="pt-3 border-t border-[#DDE3DA]/60 flex justify-between items-baseline text-sm">
              <span className="font-bold text-neutral-900">Total Amount</span>
              <span className="text-xl font-bold text-[#173D32]">
                {formatCurrency(total)}
              </span>
            </div>
          </div>

          <Button
            variant="primary"
            size="lg"
            className="w-full font-semibold shadow-xs"
            isLoading={isSubmitting}
            onClick={handleConfirmBooking}
          >
            Confirm booking
          </Button>

          {paymentOption === 'pay_after' && (
            <p className="text-center text-[11px] text-[#66716A]">
              Pay after the job by UPI or cash.
            </p>
          )}

          <div className="pt-3 border-t border-[#DDE3DA]/60 space-y-2 text-[11px] text-[#66716A]">
            {paymentOption === 'pay_after' && (
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#173D32] shrink-0" />
                <span>{PAYMENT_PROMISE}</span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#173D32] shrink-0" />
              <span>{GUARANTEE_PROMISE}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
