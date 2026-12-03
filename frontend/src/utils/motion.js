/**
 * FlashShop Animation System — Implementing 10 Classic Animation Principles
 * via Framer Motion physics & curves while respecting reduced-motion preferences.
 */

/* 1. Slow In, Slow Out — smooth acceleration out of rest & gentle deceleration */
export const EASE_SLOW_IN_OUT = [0.42, 0, 0.2, 1];
export const EASE_DRAMATIC_CURVE = [0.65, 0, 0.35, 1];

/* 2. Snappy Timing — responsive micro-interaction springs & tweens */
export const SNAPPY_SPRING = { type: 'spring', stiffness: 520, damping: 28, mass: 0.7 };
export const SNAPPY_TWEEN = { duration: 0.18, ease: [0.22, 1, 0.36, 1] };

/* 3. Follow-Through & Overlapping Action — looser damping for trailing elements */
export const FOLLOW_THROUGH_SPRING = { type: 'spring', stiffness: 260, damping: 16, mass: 0.9 };

/* 4. Squash & Stretch — organic volume-preserving deformation */
export const squashTap = {
  scaleX: 1.07,
  scaleY: 0.91,
  transition: { duration: 0.08, ease: 'easeOut' },
};

export const badgeSquashStretch = {
  initial: { scaleX: 1.35, scaleY: 0.7, y: -3 },
  animate: {
    scaleX: [1.35, 0.84, 1.12, 0.96, 1],
    scaleY: [0.7, 1.24, 0.92, 1.04, 1],
    y: [0, -5, 1, 0],
    transition: { duration: 0.45, ease: EASE_SLOW_IN_OUT },
  },
};

/* 5. Anticipation (Wind-Up) — subtle pull-back before forward release */
export const anticipationHover = {
  scale: 1.03,
  y: -2,
  transition: { type: 'spring', stiffness: 460, damping: 20 },
};

export const anticipationWindUpTap = {
  scale: 0.93,
  y: 2,
  transition: { duration: 0.09, ease: 'easeIn' },
};

/* 6. Staging the Focus — dim/blur surroundings & spotlight active layer */
export const stagingBackdrop = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.22, ease: EASE_SLOW_IN_OUT } },
  exit: { opacity: 0, transition: { duration: 0.16, ease: 'easeIn' } },
};

export const stagingDialog = {
  initial: { opacity: 0, scale: 0.9, y: 20 },
  animate: {
    opacity: 1,
    scale: [0.9, 1.02, 1],
    y: 0,
    transition: { duration: 0.32, ease: EASE_SLOW_IN_OUT },
  },
  exit: {
    opacity: 0,
    scale: 0.94,
    y: 12,
    transition: { duration: 0.16, ease: 'easeIn' },
  },
};

/* 7. Pose-to-Pose — distinct keyframe poses for structured sequences */
const poseContainerVisible = {
  opacity: 1,
  transition: { staggerChildren: 0.06, delayChildren: 0.04 },
};
export const poseContainer = {
  hidden: { opacity: 0 },
  visible: poseContainerVisible,
  show: poseContainerVisible,
};

const poseCardItemVisible = {
  opacity: 1,
  y: 0,
  scale: 1,
  transition: { type: 'spring', stiffness: 360, damping: 24 },
};
export const poseCardItem = {
  hidden: { opacity: 0, y: 22, scale: 0.95 },
  visible: poseCardItemVisible,
  show: poseCardItemVisible,
};

/* 8. Follow-Through — delayed secondary settle after main element lands */
export const followThroughReveal = (delay = 0.1) => ({
  initial: { opacity: 0, y: 12, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { ...FOLLOW_THROUGH_SPRING, delay },
  },
});

/* 9. Exaggerated Feedback — unmistakable error shake & celebratory overshoot */
export const exaggeratedShake = {
  x: [0, -10, 10, -7, 7, -3, 0],
  transition: { duration: 0.42, ease: 'easeInOut' },
};

export const exaggeratedSuccessPop = {
  initial: { scale: 0.4, opacity: 0, rotate: -12 },
  animate: {
    scale: [0.4, 1.22, 0.92, 1.05, 1],
    opacity: 1,
    rotate: [ -12, 6, -3, 0 ],
    transition: { duration: 0.55, ease: EASE_SLOW_IN_OUT },
  },
};
