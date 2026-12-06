import React, { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { apiClient } from '../../api/client';

let cachedDemoMode: boolean | null = null;

export const DemoModeBanner: React.FC = () => {
  const [isDemoMode, setIsDemoMode] = useState<boolean>(cachedDemoMode === true);

  useEffect(() => {
    if (cachedDemoMode !== null) {
      setIsDemoMode(cachedDemoMode);
      return;
    }

    let cancelled = false;
    apiClient
      .get('/settings')
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res.data?.data) ? res.data.data : [];
        const active = rows.some(
          (row: { key?: string; value?: string }) =>
            row.key === 'demo_mode_enabled' && String(row.value).toLowerCase() === 'true'
        );
        cachedDemoMode = active;
        setIsDemoMode(active);
      })
      .catch(() => {
        // Non-fatal: keep banner hidden when public settings cannot be loaded
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!isDemoMode) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-amber-400 text-amber-950 border-b border-amber-500 px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 text-center shadow-sm relative z-40"
    >
      <Info className="w-4 h-4 shrink-0" />
      <span>DEMO MODE — Temporary sample data, not real school records.</span>
    </div>
  );
};
