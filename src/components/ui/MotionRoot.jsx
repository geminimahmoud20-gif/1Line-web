import { LazyMotion, MotionConfig, domMax } from 'motion/react';

// Wrap a CRM screen once. Use `m.*`, not `motion.*`: the features load here only. domMax, not domAnimation, because
// the marker that slides between tabs (layoutId) needs layout animations. reducedMotion="user" honours the device's setting.
export default function MotionRoot({ children }) {
  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
