import React from 'react';
import type { Settings } from '@parchi/core';
import { getDict } from '../../i18n/index.js';
import { navigate, type Route } from '../../router.js';

interface AppShellProps {
  settings: Settings;
  todayCount: number;
  todayDate: string;
  route: Route;
  serverUnreachable: boolean;
  onToggleLang: (lang: 'hi' | 'en') => void;
  children: React.ReactNode;
}

export function AppShell({
  settings,
  todayCount,
  todayDate,
  route,
  serverUnreachable,
  onToggleLang,
  children,
}: AppShellProps) {
  const dict = getDict(settings.uiLang);
  const activeTab =
    route.name === 'slip' ? 'aaj' : route.name === 'verify' ? 'hisaab' : route.name;

  const navItems: Array<{ id: 'aaj' | 'khata' | 'dar' | 'hisaab'; hi: string; en: string; target: Route }> = [
    { id: 'aaj', hi: dict.nav.aaj.hi, en: dict.nav.aaj.en, target: { name: 'aaj' } },
    { id: 'khata', hi: dict.nav.khata.hi, en: dict.nav.khata.en, target: { name: 'khata' } },
    { id: 'dar', hi: dict.nav.dar.hi, en: dict.nav.dar.en, target: { name: 'dar' } },
    { id: 'hisaab', hi: dict.nav.hisaab.hi, en: dict.nav.hisaab.en, target: { name: 'hisaab' } },
  ];

  const firmDisplay =
    settings.uiLang === 'hi'
      ? `${settings.mandiNameHi} · ${settings.firmNameHi}`
      : `${settings.mandiNameEn} · ${settings.firmNameEn}`;

  return (
    <div className="app-shell">
      <header className="top-bar no-print">
        <div className="top-bar-firm">
          <span className="top-bar-firm-name">{firmDisplay}</span>
        </div>
        <div className="top-bar-meta">
          <span className="mono">{todayDate}</span>
          <span>
            {settings.uiLang === 'hi' ? 'आज:' : 'Today:'}{' '}
            <strong className="mono">{todayCount}</strong>{' '}
            {settings.uiLang === 'hi' ? 'पर्ची' : 'slips'}
          </span>
          <div className="lang-toggle" role="group" aria-label="Language">
            <button
              type="button"
              className={settings.uiLang === 'hi' ? 'active' : ''}
              onClick={() => onToggleLang('hi')}
              aria-pressed={settings.uiLang === 'hi'}
            >
              हिं
            </button>
            <button
              type="button"
              className={settings.uiLang === 'en' ? 'active' : ''}
              onClick={() => onToggleLang('en')}
              aria-pressed={settings.uiLang === 'en'}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      <div className="app-body">
        <nav className="nav-rail no-print" aria-label="Primary navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => navigate(item.target)}
              aria-current={activeTab === item.id ? 'page' : undefined}
            >
              <span className="nav-item-hi">{item.hi}</span>
              <span className="nav-item-en">{item.en}</span>
            </button>
          ))}
        </nav>

        <main className="main-content">
          {serverUnreachable && (
            <div className="offline-banner no-print" role="status">
              {dict.aaj.serverDown}
            </div>
          )}
          {children}
        </main>
      </div>

      <nav className="bottom-nav no-print" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => navigate(item.target)}
            aria-current={activeTab === item.id ? 'page' : undefined}
          >
            <span className="nav-item-hi">{item.hi}</span>
            <span className="nav-item-en">{item.en}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
