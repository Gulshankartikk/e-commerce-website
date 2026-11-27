import { useEffect, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { motion, AnimatePresence } from 'framer-motion';
import { clearCartArc, pulseCart } from '../../features/uiSlice.js';

/**
 * Moving in Arcs: animates a product thumbnail/dot along a curved parabolic arc
 * from the clicked Add-to-Cart button to the Navbar Cart icon, then triggers
 * a Squash & Stretch catch pulse on the Cart badge.
 */
export default function CartFlyOverlay() {
  const dispatch = useDispatch();
  const arcItem = useSelector((s) => s.ui.cartArc);
  const [flight, setFlight] = useState(null);

  useEffect(() => {
    if (!arcItem) return;
    const targetEl = document.querySelector('[data-cart-target="true"]');
    if (!targetEl) {
      dispatch(pulseCart());
      dispatch(clearCartArc());
      return;
    }
    const targetRect = targetEl.getBoundingClientRect();
    const endX = targetRect.left + targetRect.width / 2;
    const endY = targetRect.top + targetRect.height / 2;
    const startX = arcItem.x;
    const startY = arcItem.y;
    // Control peak creates a true curved arc above the straight line
    const peakY = Math.min(startY, endY) - 90;
    const midX = (startX + endX) / 2;

    setFlight({
      id: arcItem.id,
      image: arcItem.image,
      startX,
      startY,
      midX,
      peakY,
      endX,
      endY,
    });

    const timer = setTimeout(() => {
      setFlight(null);
      dispatch(pulseCart());
      dispatch(clearCartArc());
    }, 560);

    return () => clearTimeout(timer);
  }, [arcItem, dispatch]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[100]" aria-hidden="true">
      <AnimatePresence>
        {flight && (
          <motion.div
            key={flight.id}
            initial={{
              x: flight.startX - 18,
              y: flight.startY - 18,
              scale: 0.75,
              scaleX: 1.25,
              scaleY: 0.8,
              opacity: 1,
              rotate: -14,
            }}
            animate={{
              x: [flight.startX - 18, flight.midX - 18, flight.endX - 18],
              y: [flight.startY - 18, flight.peakY - 18, flight.endY - 18],
              scale: [0.85, 1.15, 0.45],
              scaleX: [1.2, 0.9, 1.1],
              scaleY: [0.85, 1.15, 0.9],
              opacity: [1, 1, 0.2],
              rotate: [-14, 10, 22],
            }}
            exit={{ opacity: 0, scale: 0 }}
            transition={{
              duration: 0.54,
              times: [0, 0.45, 1],
              ease: [0.42, 0, 0.2, 1],
            }}
            className="fixed left-0 top-0 h-9 w-9 overflow-hidden rounded-full border-2 border-[#087F65] bg-white shadow-[0_6px_18px_rgba(8,127,101,0.35)] flex items-center justify-center"
          >
            {flight.image ? (
              <img src={flight.image} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="h-3 w-3 rounded-full bg-[#087F65]" />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
