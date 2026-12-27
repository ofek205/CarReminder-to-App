import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';

export function isPrerenderedMarketingDocument() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname || '';
  if (!(path === '/website' || path.startsWith('/website/'))) return false;
  const root = document.getElementById('root');
  return !!(root && root.querySelector('.cm-site'));
}

function needsFullApp(pathname) {
  const path = (pathname || '').replace(/\/+$/, '') || '/';
  if (path === '/website/vehicle-check') return true;
  return !(path === '/website' || path.startsWith('/website/'));
}

function LeaveLiteShell() {
  const location = useLocation();
  useEffect(() => {
    window.__crMarketingHydrated = true;
  }, []);
  useEffect(() => {
    if (!needsFullApp(location.pathname)) return;
    const next = `${location.pathname}${location.search}${location.hash}`;
    window.location.assign(next);
  }, [location.pathname, location.search, location.hash]);
  return null;
}

export async function bootMarketingLite(rootEl) {
  const { default: Marketing } = await import('@/pages/Marketing.jsx');
  ReactDOM.hydrateRoot(
    rootEl,
    <BrowserRouter>
      <Marketing />
      <LeaveLiteShell />
    </BrowserRouter>,
  );
}
