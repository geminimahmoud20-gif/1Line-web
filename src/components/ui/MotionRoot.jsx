import { LazyMotion, MotionConfig, domMax } from 'motion/react';

// Wrap a CRM screen once. LazyMotion with `m.*` (not `motion.*`) keeps the bundle small; domMax is needed
// for the layoutId marker that slides under tabs (domAnimation leaves it jumping).
// reducedMotion="user" honours the device's "reduce motion" setting.
export default function MotionRoot({ children }) {
  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
