import { createContext, useContext, useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { priceBreakdown } from '../lib/pricing';
import { SERVICES, getServiceNumericPrice, normalizeBhk, normalizeQuantity } from '../data/servicesData';

const CartContext = createContext(null);

// saved carts can hold old sizes and prices, so work both out again
function refreshSavedItem(item) {
  const service = SERVICES.find((s) => s.id === item.serviceId);
  if (!service) return item;
  const bhk = normalizeBhk(service.pricing, item.bhk);
  // carpet cleaning used to start at 599 sq ft by mistake
  const hasOldCarpetStart = service.pricing.minCharge && item.pricing?.min === item.quantity;
  const quantity = normalizeQuantity(service.pricing, hasOldCarpetStart ? undefined : item.quantity);
  return { ...item, pricing: service.pricing, bhk, quantity, price: getServiceNumericPrice(service, bhk, quantity) };
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    try {
      const saved = localStorage.getItem('serveease_guest_cart');
      return saved ? JSON.parse(saved).map(refreshSavedItem) : [];
    } catch {
      return [];
    }
  });

  const [selectedBhk, setSelectedBhkState] = useState(() => {
    try {
      return localStorage.getItem('serveease_selected_bhk') || '2BHK';
    } catch {
      return '2BHK';
    }
  });

  const setSelectedBhk = (bhk) => {
    setSelectedBhkState(bhk);
    try {
      localStorage.setItem('serveease_selected_bhk', bhk);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem('serveease_guest_cart', JSON.stringify(items));
    } catch {
      // ignore
    }
  }, [items]);

  const addToCart = (service, options = {}) => {
    if (!service) return;
    const effectiveBhk = normalizeBhk(
      service.pricing,
      typeof options === 'string' ? options : (options.bhk || selectedBhk)
    );

    const quantity = normalizeQuantity(service.pricing, options?.quantity);

    const price = getServiceNumericPrice(service, effectiveBhk, quantity);

    if (items.some((i) => i.serviceId === service.id && i.bhk === effectiveBhk)) {
      toast.success(`'${service.name}' is already in your cart`);
      return;
    }

    const newItem = {
      cartItemId: `${service.id}-${effectiveBhk || 'std'}-${Date.now()}`,
      serviceId: service.id,
      name: service.name,
      category: service.category,
      description: service.description,
      pricing: service.pricing,
      isBhkEligible: service.pricing?.kind === 'per_bhk',
      bhk: effectiveBhk,
      quantity,
      price,
    };
    setItems((prev) => [...prev, newItem]);
    toast.success(`Added '${service.name}' to cart`);
  };

  const addMultipleToCart = (servicesList) => {
    const updated = [...items];
    let addedCount = 0;
    servicesList.forEach(({ service, bhk = selectedBhk, quantity: requestedQuantity }) => {
      const quantity = normalizeQuantity(service.pricing, requestedQuantity);
      const effectiveBhk = normalizeBhk(service.pricing, bhk);
      const exists = updated.some((i) => i.serviceId === service.id && i.bhk === effectiveBhk);
      if (!exists) {
        const price = getServiceNumericPrice(service, effectiveBhk, quantity);
        updated.push({
          cartItemId: `${service.id}-${effectiveBhk || 'std'}-${Date.now()}-${Math.random()}`,
          serviceId: service.id,
          name: service.name,
          category: service.category,
          description: service.description,
          pricing: service.pricing,
          isBhkEligible: service.pricing?.kind === 'per_bhk',
          bhk: effectiveBhk,
          quantity,
          price,
        });
        addedCount += 1;
      }
    });
    setItems(updated);
    if (addedCount > 0) {
      toast.success(`Added ${addedCount} services to your cart`);
    } else {
      toast('Selected services are already in your cart');
    }
  };

  const removeFromCart = (cartItemId) => {
    const found = items.find((i) => i.cartItemId === cartItemId);
    if (!found) return;
    setItems((prev) => prev.filter((i) => i.cartItemId !== cartItemId));
    toast.success(`Removed '${found.name}' from cart`);
  };

  // per-BHK services count as in the cart only for the BHK that was added
  const isInCart = (service, bhk = selectedBhk) => {
    const effectiveBhk = normalizeBhk(service.pricing, bhk);
    return items.some((i) => i.serviceId === service.id && i.bhk === effectiveBhk);
  };

  const updateBhk = (cartItemId, newBhk) => {
    const found = items.find((i) => i.cartItemId === cartItemId);
    if (found?.pricing?.kind !== 'per_bhk') return;
    const bhk = normalizeBhk(found.pricing, newBhk);
    if (items.some((i) => i !== found && i.serviceId === found.serviceId && i.bhk === bhk)) {
      toast.error(`'${found.name}' for ${bhk} is already in your cart`);
      return;
    }
    const price = found.pricing.prices[bhk];
    setItems((prev) => prev.map((i) => (i.cartItemId === cartItemId ? { ...i, bhk, price } : i)));
  };

  const updateQuantity = (cartItemId, newQuantity) => {
    const found = items.find((i) => i.cartItemId === cartItemId);
    if (!found) return;
    const quantity = normalizeQuantity(found.pricing, newQuantity);
    const price = getServiceNumericPrice(found, found.bhk, quantity);
    setItems((prev) => prev.map((i) => (i.cartItemId === cartItemId ? { ...i, quantity, price } : i)));
    toast.success(`Updated '${found.name}' in your cart`);
  };

  const clearCart = () => {
    setItems([]);
  };

  const { subtotal, tax, platformFee, total } = priceBreakdown(
    items.reduce((sum, item) => sum + (Number(item.price) || 0), 0)
  );

  const value = {
    items,
    cartCount: items.length,
    subtotal,
    tax,
    platformFee,
    total,
    selectedBhk,
    setSelectedBhk,
    addToCart,
    addMultipleToCart,
    removeFromCart,
    isInCart,
    updateBhk,
    updateQuantity,
    clearCart,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
