import { useRef } from 'react';
import { useScreenMotion } from '../../hooks/useScreenMotion';
import './crm-motion.css';

/** The part of the CRM beside the menu. view: which screen is open, so its entrance plays once each time */
export default function CrmContentArea({ view, children }) {
  const ref = useRef(null);
  useScreenMotion(ref, view);
  return <div ref={ref} className="crm-content-area" id="crm-main-content">{children}</div>;
}
