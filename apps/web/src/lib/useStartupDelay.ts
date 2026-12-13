import { useEffect, useState } from "react";

// Keep fast sign-ins unchanged. Give slower starts accessible feedback.
export function useStartupDelay(waiting: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 2500);
    return () => window.clearTimeout(timer);
  }, [waiting]);
  return waiting && slow;
}
