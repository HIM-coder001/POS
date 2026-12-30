/* eslint-disable react-refresh/only-export-components, react-hooks/set-state-in-effect */

import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import { normalizeEnabledModules } from '../config/industries';

const SettingsContext = createContext(null);

const DEFAULTS = {
  name: 'Duka POS',
  logoUrl: '',
  vatEnabled: true,
  vatRate: 16,
  gatewayMpesa: true,
  gatewayCash:  true,
  gatewayCard:  true,
  gatewaySplit: true,
  preventOverselling: true,
  requireManagerApprovalRemove: false,
  allowDiscounts: true,
  requireCustomerOnSale: false,
  allowRefunds: true,
  receiptFontType:         'Arial',
  receiptFontSize:         'medium',
  receiptShowTaxBreakdown: false,
  receiptShowServedBy:     true,
  receiptShowDateTime:     true,
  receiptPhone:            '',
  receiptAddress:          '',
  subscriptionStatus:      'none',
  subscriptionPlan:        null,
  subscriptionBillingCycle: null,
  subscriptionTrialUsed:   false,
  subscriptionTrialStartedAt: null,
  subscriptionTrialEndsAt: null,
  subscriptionPaymentStatus: 'none',
  subscriptionPaymentRef:  '',
  subscriptionPaymentPhone:'',
  subscriptionPaymentAmount: 0,
  subscriptionPaidAt:      null,
  subscriptionExpiresAt:   null,
  businessType:            null,
  enabledModules:          [],
  rolePermissions:         {},
};

function safeReadJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

export const SettingsProvider = ({ children }) => {
  const [settings, setSettings] = useState(DEFAULTS);
  const [loaded,   setLoaded]   = useState(false);

  const loadSettings = useCallback(() => {
    const user = safeReadJson('duka_user');
    if (!user?.token) {
      setLoaded(true);
      return Promise.resolve();
    }
    return api.get('/settings')
      .then(({ data }) => {
        setSettings(prev => ({ ...prev, ...data }));
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  useEffect(() => { loadSettings(); }, [loadSettings]);

  // Called by Settings page after a successful save so Checkout sees changes immediately
  const refreshSettings = loadSettings;

  // Resolve the active module list for the selected industry profile
  const enabledModules = normalizeEnabledModules(settings.businessType, settings.enabledModules);

  // Derive the enabled payment methods list for Checkout
  const enabledMethods = [
    settings.gatewayCash  && { id: 'cash',  label: 'Cash',   icon: 'payments'    },
    settings.gatewayCard  && { id: 'card',  label: 'Card',   icon: 'credit_card' },
    settings.gatewayMpesa && { id: 'mpesa', label: 'M-Pesa', icon: 'smartphone'  },
    settings.gatewaySplit && { id: 'split', label: 'Split',  icon: 'call_split'  },
    enabledModules.includes('wholesale') && { id: 'credit', label: 'Credit', icon: 'account_balance_wallet' },
  ].filter(Boolean);

  return (
    <SettingsContext.Provider value={{ settings, setSettings, refreshSettings, enabledMethods, enabledModules, loaded }}>
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be inside SettingsProvider');
  return ctx;
};
