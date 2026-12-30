# Attribution

Shiori ships data and libraries made by others. The dictionary files generated in `public/dict/` are an adaptation of the data below and are distributed under the same license, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Dictionary data

- **JMdict** and **KANJIDIC2**, by the [Electronic Dictionary Research and Development Group (EDRDG)](https://www.edrdg.org/), Jim Breen and the JMdict contributors. Used under the [EDRDG licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0).
- **@langle/ja** and **@langle/ja-en** ([Langle](https://github.com/stkhat/langle)): a selection of JMdict entries with frequency ranks and English meanings. Their own sources: JMdict (EDRDG), English Wiktionary via [kaikki.org](https://kaikki.org/), [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (OpenSubtitles 2018), the [Leipzig Corpora Collection](https://wortschatz.uni-leipzig.de/) and [Tatoeba](https://tatoeba.org/). License: CC BY-SA 4.0.
- **kanjidic2-json**: KANJIDIC2 converted to JSON. The data is EDRDG's (CC BY-SA 4.0).

- **JLPT levels N5–N1**: [Jonathan Waller's JLPT Resources](https://www.tanos.co.uk/jlpt/) (CC BY), as included in kanjidic2-json.
- **KanjiVG** by Ulrich Apel ([kanjivg.tagaini.net](https://kanjivg.tagaini.net)), CC BY-SA 3.0: stroke paths, stroke order and component trees. `data/kanjivg.json.gz` and the stroke files built from it are an adaptation under the same license.
- **Japanese radical names** from [Kanji alive](https://github.com/kanjialive/kanji-data-media) by Harumi Hibino Lory and Arno Bosse (CC BY 4.0), through [@johnmorrisdotca/bushu](https://www.npmjs.com/package/@johnmorrisdotca/bushu).
- **Old and new kanji forms** from [kyujitai](https://github.com/hakatashi/kyujitai.js) (MIT).

Changes made by Shiori: entries were reformatted, sense lists shortened to eight senses, KanjiVG reduced to paths, stroke-number positions and named components, and the data split into files by hash.

## Morphological analysis

- **kuromoji.js** ([@patdx/kuromoji](https://github.com/patdx/kuromoji.js)), Apache License 2.0, with the **IPADIC** dictionary (© Nara Institute of Science and Technology; ICOT Free Software license).

## Libraries

React (MIT), React Router (MIT), Dexie.js (Apache 2.0), i18next and react-i18next (MIT), ts-fsrs (MIT), Workbox and vite-plugin-pwa (MIT), Vite (MIT).

## Fonts

Shippori Mincho and Zen Kaku Gothic New, loaded from Google Fonts (SIL Open Font License 1.1). The app icon uses Noto Serif CJK JP (SIL Open Font License 1.1).
