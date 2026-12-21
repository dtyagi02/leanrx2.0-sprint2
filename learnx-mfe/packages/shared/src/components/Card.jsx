import { motion, useReducedMotion } from 'framer-motion';

export function Card({ children, className = '' }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={`card ${className}`}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.22, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
}
