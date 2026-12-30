/* eslint-disable react-refresh/only-export-components, react-hooks/set-state-in-effect */

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuth } from './AuthContext';

const DeviceContext = createContext(null);

export const DEVICE_STORAGE_KEY = 'duka_paired_device';
export const HEARTBEAT_INTERVAL_MS = 60 * 1000;

const EMPTY_DEVICE_CONTEXT = {
  pairedDevice: null,
  pairDevice: () => {},
  unpairDevice: () => {},
  lastHeartbeatAt: null,
  isPairedOnline: false,
  heartbeatError: '',
};

function readStoredDevice() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DEVICE_STORAGE_KEY) || 'null');
    if (!parsed?._id || !parsed?.code) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredDevice(device) {
  try {
    if (device) localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(device));
    else localStorage.removeItem(DEVICE_STORAGE_KEY);
  } catch {
    // ignore storage failures
  }
}

export const DeviceProvider = ({ children }) => {
  const { user } = useAuth();
  const [pairedDevice, setPairedDevice] = useState(readStoredDevice);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState(null);
  const [isPairedOnline, setIsPairedOnline] = useState(false);
  const [heartbeatError, setHeartbeatError] = useState('');

  const pairDevice = useCallback((device) => {
    if (!device?._id || !device?.code) return;
    const stored = {
      _id: device._id,
      code: device.code,
      name: device.name || 'Paired device',
      branch: device.branch || '',
      type: device.type || 'pos_terminal',
    };
    writeStoredDevice(stored);
    setPairedDevice(stored);
    setLastHeartbeatAt(null);
    setIsPairedOnline(false);
    setHeartbeatError('');
  }, []);

  const unpairDevice = useCallback(() => {
    writeStoredDevice(null);
    setPairedDevice(null);
    setLastHeartbeatAt(null);
    setIsPairedOnline(false);
    setHeartbeatError('');
  }, []);

  const deviceId = pairedDevice?._id;
  const deviceCode = pairedDevice?.code;
  const authToken = user?.token;

  useEffect(() => {
    if (!authToken || !deviceId || !deviceCode) {
      setIsPairedOnline(false);
      return undefined;
    }

    let active = true;
    let inFlight = false;

    const clearPairing = (message, notify) => {
      writeStoredDevice(null);
      setPairedDevice(null);
      setLastHeartbeatAt(null);
      setIsPairedOnline(false);
      setHeartbeatError(message);
      if (notify) toast.error(notify);
    };

    const beat = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const { data } = await api.post('/devices/heartbeat', { deviceId, code: deviceCode });
        if (!active) return;
        setLastHeartbeatAt(data?.device?.lastSeenAt || new Date().toISOString());
        setIsPairedOnline(true);
        setHeartbeatError('');
        if (data?.device?._id === deviceId) {
          setPairedDevice((prev) => {
            if (!prev || prev._id !== deviceId) return prev;
            const next = {
              ...prev,
              name: data.device.name || prev.name,
              branch: data.device.branch || prev.branch,
              type: data.device.type || prev.type,
            };
            if (JSON.stringify(next) !== JSON.stringify(prev)) writeStoredDevice(next);
            return next;
          });
        }
      } catch (err) {
        if (!active) return;
        const status = err?.response?.status;
        if (status === 403) {
          const message = err.response?.data?.message || 'This device was disabled by an administrator.';
          clearPairing(message, 'Paired device was disabled. Pairing cleared.');
        } else if (status === 404) {
          clearPairing('', 'Paired device no longer exists. Pairing cleared.');
        } else {
          setIsPairedOnline(false);
        }
      } finally {
        inFlight = false;
      }
    };

    beat();
    const timer = window.setInterval(beat, HEARTBEAT_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [authToken, deviceId, deviceCode]);

  return (
    <DeviceContext.Provider
      value={{
        pairedDevice,
        pairDevice,
        unpairDevice,
        lastHeartbeatAt,
        isPairedOnline,
        heartbeatError,
      }}
    >
      {children}
    </DeviceContext.Provider>
  );
};

export const useDevice = () => useContext(DeviceContext) || EMPTY_DEVICE_CONTEXT;
