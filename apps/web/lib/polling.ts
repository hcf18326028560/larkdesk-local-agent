"use client";

import { useEffect, useState } from "react";

export function usePolling<T>(loader: () => Promise<T>, deps: unknown[], intervalMs = 3000) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function run() {
      try {
        const next = await loader();
        if (active) {
          setData(next);
          setError(null);
        }
      } catch (loaderError) {
        if (active) {
          setError(loaderError instanceof Error ? loaderError.message : String(loaderError));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void run();
    const timer = window.setInterval(() => {
      void run();
    }, intervalMs);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, deps);

  return {
    data,
    loading,
    error,
  };
}
