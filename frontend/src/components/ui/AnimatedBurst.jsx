import { AnimatePresence, motion } from 'framer-motion';

const ANGLES = [0, 60, 120, 180, 240, 300];

/**
 * Secondary Action radial sparkle burst triggered alongside primary heart/check/add actions.
 */
export default function AnimatedBurst({ trigger, color = '#087F65', radius = 22 }) {
  if (!trigger) return null;
  return (
    <AnimatePresence>
      <span
        key={trigger}
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
        aria-hidden="true"
      >
        {ANGLES.map((deg, idx) => {
          const rad = (deg * Math.PI) / 180;
          const tx = Math.cos(rad) * radius;
          const ty = Math.sin(rad) * radius;
          return (
            <motion.span
              key={deg}
              initial={{ x: 0, y: 0, scale: 0.4, opacity: 1 }}
              animate={{
                x: [0, tx * 0.75, tx],
                y: [0, ty * 0.75, ty],
                scale: [0.4, 1.15, 0],
                opacity: [1, 0.9, 0],
              }}
              transition={{ duration: 0.48, delay: idx * 0.015, ease: [0.22, 1, 0.36, 1] }}
              style={{ backgroundColor: color }}
              className="absolute h-1.5 w-1.5 rounded-full"
            />
          );
        })}
      </span>
    </AnimatePresence>
  );
}
