# Facet

Спокойный таймер и тренажёр для спидкубинга. Работает на Mac и iPhone, без интернета, без рекламы и регистрации.
*A calm speedcubing timer and trainer for Mac and iPhone. Works offline, no ads, no sign-up. [English below](#english).*

![Facet](docs/screenshot.png)
*Данные на снимке придуманы. The data in the picture is made up.*

## По-русски

- **Таймер:** скрамблы случайного состояния, инспекция 15 с, +2 и DNF, режим этапов (крест, F2L, OLL, PLL).
- **Формулы:** 119 случаев F2L, OLL и PLL с картинками. Каждая формула проверена моделью кубика. С чего начинать, видно сразу.
- **Тренировка:** скорость рук и узнавание случаев, повторение по FSRS.
- **Статистика:** ao5, ao12, ao50, ao100, рекорды, графики.
- **Обучение:** короткие уроки и экзамены. Отдельный раздел для 2×2 и 4×4.
- **Синхронизация** через твой собственный приватный репозиторий на GitHub. Своего сервера у приложения нет.

**На iPhone:** открой страницу приложения в Safari → «Поделиться» → «На экран „Домой“».

**На Mac:** нужны Node.js и Xcode Command Line Tools.

```bash
cd app && npm ci && cd .. && scripts/build.sh
```

## English

- **Timer:** random-state scrambles, 15 s inspection, +2 and DNF, split times by stage.
- **Formulas:** 119 F2L, OLL and PLL cases with pictures, every one checked against a cube model.
- **Training:** hand speed and recognition, spaced repetition with FSRS.
- **Statistics:** ao5, ao12, ao50, ao100, records, charts.
- **Lessons and exams**, plus a section for 2×2 and 4×4.
- **Sync** through your own private GitHub repository `facet-data`. There is no server.

On iPhone open the app page in Safari → Share → Add to Home Screen. On Mac run the command above.

## Лицензия / Licence

[MIT](LICENSE). Библиотеки и их лицензии / libraries and their licences: [licenses.txt](app/public/licenses.txt).
