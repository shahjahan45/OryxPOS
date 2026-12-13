"use client";
import { MotionConfig } from "motion/react";

/** Motion animations follow the device's "reduce motion" setting, like the CSS animations do. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
