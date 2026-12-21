// Wraps a page's title + optional action button, with a small entrance
// animation. `eyebrow` is the small label above the title (e.g. "Overview").

import { motion, useReducedMotion } from 'framer-motion';

export function PageSection({ eyebrow, title, actions, children }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.section
      className="page-section"
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.24, ease: 'easeOut' }}
    >
      <div className="page-title">
        <div>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1>{title}</h1>
        </div>
        {actions}
      </div>
      {children}
    </motion.section>
  );
}
