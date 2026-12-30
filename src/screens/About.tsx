import { useTranslation } from 'react-i18next';
import { TopBar } from '../components/ui';
import { DICT_META } from '../dict/lookup';

const SOURCES = [
  {
    name: 'JMdict / KANJIDIC2',
    by: 'Electronic Dictionary Research and Development Group (EDRDG)',
    license: 'CC BY-SA 4.0',
    url: 'https://www.edrdg.org/edrdg/licence.html',
  },
  {
    name: '@langle/ja, @langle/ja-en',
    by: 'Langle (JMdict, English Wiktionary vía kaikki.org, FrequencyWords, Leipzig Corpora, Tatoeba)',
    license: 'CC BY-SA 4.0',
    url: 'https://github.com/stkhat/langle',
  },
  { name: 'kanjidic2-json', by: 'KANJIDIC2 (EDRDG)', license: 'CC BY-SA 4.0', url: 'https://www.edrdg.org/kanjidic/kanjd2index_legacy.html' },
  { name: 'JLPT N5–N1', by: "Jonathan Waller's JLPT Resources", license: 'CC BY', url: 'https://www.tanos.co.uk/jlpt/' },
  { name: 'KanjiVG', by: 'Ulrich Apel', license: 'CC BY-SA 3.0', url: 'https://kanjivg.tagaini.net' },
  { name: 'Kanji alive (radical names)', by: 'Harumi Hibino Lory, Arno Bosse; via @johnmorrisdotca/bushu', license: 'CC BY 4.0', url: 'https://github.com/kanjialive/kanji-data-media' },
  { name: 'kyujitai', by: 'Koki Takahashi (hakatashi)', license: 'MIT', url: 'https://github.com/hakatashi/kyujitai.js' },
  { name: 'kuromoji.js (@patdx/kuromoji) + IPADIC', by: 'Takuya Asano, patdx; IPADIC (NAIST)', license: 'Apache 2.0 / IPADIC', url: 'https://github.com/patdx/kuromoji.js' },
  { name: 'ts-fsrs', by: 'Open Spaced Repetition', license: 'MIT', url: 'https://github.com/open-spaced-repetition/ts-fsrs' },
  { name: 'Google Cloud Vision, Cloud Translation', by: 'Google', license: 'Google Cloud Terms', url: 'https://cloud.google.com/terms' },
];

export default function About() {
  const { t } = useTranslation();
  return (
    <>
      <TopBar back="/settings" title={t('about.title')} />
      <main className="content stack">
        <div className="card">
          <div className="row">
            <span className="brand-mark">栞</span>
            <div>
              <b>Shiori</b> · v{__APP_VERSION__}
              <div className="small muted">{t('about.tagline')}</div>
            </div>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            {t('about.dictionary', { entries: DICT_META.counts.entries.toLocaleString(), kanji: DICT_META.counts.kanji.toLocaleString() })}
          </p>
        </div>
        <div className="section-title">{t('about.sources')}</div>
        <div className="list">
          {SOURCES.map((s) => (
            <a key={s.name} href={s.url} target="_blank" rel="noreferrer">
              <div className="grow">
                <div style={{ fontWeight: 700 }}>{s.name}</div>
                <div className="small muted">{s.by}</div>
                <div className="small">{s.license}</div>
              </div>
            </a>
          ))}
        </div>
        <p className="small muted">{t('about.shareAlike')}</p>
      </main>
    </>
  );
}
