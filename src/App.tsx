import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { HashRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Icon, ToastProvider } from './components/ui';
import { useDueCount } from './lib/hooks';
import { useSettings } from './lib/settings';
import About from './screens/About';
import Capture from './screens/Capture';
import Kanji from './screens/Kanji';
import Library from './screens/Library';
import MaterialScreen from './screens/Material';
import Reader from './screens/Reader';
import Review from './screens/Review';
import Settings from './screens/Settings';
import Vocabulary from './screens/Vocabulary';

function TabBar() {
  const { t } = useTranslation();
  const due = useDueCount();
  const { pathname } = useLocation();
  const libraryActive = pathname === '/' || pathname.startsWith('/m/') || pathname.startsWith('/p/');
  return (
    <nav className="tabbar" aria-label="main">
      <NavLink to="/" className={() => (libraryActive ? 'active' : '')} end>
        <span className="glyph">本</span>
        <span>{t('nav.library')}</span>
      </NavLink>
      <NavLink to="/review">
        <span className="glyph">復</span>
        <span>{t('nav.review')}</span>
        {due > 0 && <span className="count">{due > 99 ? '99+' : due}</span>}
      </NavLink>
      <NavLink to="/capture" aria-label={t('nav.capture')}>
        <span className="capture-btn">
          <Icon name="camera" />
        </span>
      </NavLink>
      <NavLink to="/vocab">
        <span className="glyph">語</span>
        <span>{t('nav.vocab')}</span>
      </NavLink>
      <NavLink to="/settings">
        <span className="glyph">設</span>
        <span>{t('nav.settings')}</span>
      </NavLink>
    </nav>
  );
}

function LanguageSync() {
  const { uiLang } = useSettings();
  const { i18n } = useTranslation();
  useEffect(() => {
    if (i18n.language !== uiLang) i18n.changeLanguage(uiLang);
    document.documentElement.lang = uiLang;
  }, [uiLang, i18n]);
  return null;
}

export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <LanguageSync />
        <div className="app">
          <Routes>
            <Route path="/" element={<Library />} />
            <Route path="/m/:id" element={<MaterialScreen />} />
            <Route path="/p/:id" element={<Reader />} />
            <Route path="/capture" element={<Capture />} />
            <Route path="/review" element={<Review />} />
            <Route path="/vocab" element={<Vocabulary />} />
            <Route path="/k/:ch" element={<Kanji />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/about" element={<About />} />
            <Route path="*" element={<Library />} />
          </Routes>
          <TabBar />
        </div>
      </ToastProvider>
    </HashRouter>
  );
}
