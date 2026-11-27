import { AnimatePresence, motion } from 'framer-motion';
import { IconX } from './icons.jsx';
import { useEffect } from 'react';
import { stagingBackdrop, stagingDialog } from '../../utils/motion.js';

/** Accessible animated modal. */
export default function Modal({ open, onClose, title, children, maxWidth = 'max-w-2xl' }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    if (open) document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          variants={stagingBackdrop}
          initial="initial"
          animate="animate"
          exit="exit"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`bg-white border border-[#E4EAE6] shadow-xl w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl p-6 text-[#202923]`}
            variants={stagingDialog}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-[#E4EAE6] pb-3">
              <h3 className="text-lg font-bold text-[#202923]">{title}</h3>
              <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-[#65716A] transition-colors hover:bg-[#EAF4EF] hover:text-[#066B55]"><IconX size={20} /></button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
