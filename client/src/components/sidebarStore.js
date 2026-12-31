import { useSyncExternalStore } from 'react';

const COLLAPSE_KEY = 'duka_sidebar_collapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

let state = { collapsed: readCollapsed(), mobileOpen: false };
const listeners = new Set();
const serverState = { collapsed: false, mobileOpen: false };

function emit() {
  listeners.forEach((listener) => listener());
}

function update(patch) {
  const next = { ...state, ...patch };
  if (next.collapsed === state.collapsed && next.mobileOpen === state.mobileOpen) return;
  state = next;
  emit();
}

export function setSidebarCollapsed(value) {
  const next = Boolean(value);
  try {
    localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
  } catch {
    // ignore storage failures
  }
  update({ collapsed: next });
}

export function toggleSidebarCollapsed() {
  setSidebarCollapsed(!state.collapsed);
}

export function setMobileSidebarOpen(value) {
  update({ mobileOpen: Boolean(value) });
}

export function toggleMobileSidebar() {
  setMobileSidebarOpen(!state.mobileOpen);
}

export function useSidebarState() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => serverState,
  );
}
