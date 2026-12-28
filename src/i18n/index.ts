import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getSettings } from '../lib/settings';
import en from './en';
import es from './es';
import pt from './pt';

export const resources = { es: { translation: es }, en: { translation: en }, pt: { translation: pt } };

i18n.use(initReactI18next).init({
  resources,
  lng: getSettings().uiLang,
  fallbackLng: 'es',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
