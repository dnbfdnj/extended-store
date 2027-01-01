import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppConfig } from './lib';

const fallbackConfig: AppConfig = {
  paymentsMode: 'demo',
  checkoutOpen: false,
  stripeTestMode: false,
  discordConfigured: false,
  discordInviteUrl: null,
  storeUrl: '',
};

const ConfigContext = createContext<AppConfig>(fallbackConfig);

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig>(fallbackConfig);

  useEffect(() => {
    let active = true;
    fetch('/api/config', { credentials: 'same-origin' })
      .then((response) => (response.ok ? (response.json() as Promise<AppConfig>) : null))
      .then((data) => {
        if (active && data) setConfig({ ...fallbackConfig, ...data });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  return <ConfigContext.Provider value={config}>{children}</ConfigContext.Provider>;
}

export function useConfig(): AppConfig {
  return useContext(ConfigContext);
}
