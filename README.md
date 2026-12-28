# Facet

A calm speedcubing timer and trainer for Mac and iPhone. Works offline, no ads, no sign-up. In English and Russian.
*Спокойный таймер и тренажёр для спидкубинга. [По-русски ниже](#по-русски).*

<a href="https://github.com/aitela3d/facet/releases/latest/download/Facet.dmg"><img alt="Download Facet for Mac" src="https://img.shields.io/badge/Download-Facet%20for%20Mac-2EA043?style=for-the-badge&logo=apple&logoColor=white"></a>

Or **[open Facet](https://aitela3d.github.io/facet/)** in the browser, on a phone or a computer.

![Statistics in Facet: best time, averages and a chart of 260 solves](docs/screenshot.png)
<sub>The data in the picture is made up.</sub>

- **Timer:** random-state scrambles, 15 s inspection, +2 and DNF, split times by stage (cross, F2L, OLL, PLL).
- **Formulas:** 119 F2L, OLL and PLL cases with pictures, every one checked against a cube model.
- **Training:** hand speed and case recognition, spaced repetition with FSRS.
- **Statistics:** ao5, ao12, ao50, ao100, records, charts.
- **Learning:** short lessons and exams, plus a section for 2×2 and 4×4.
- **Sync** through your own private GitHub repository `facet-data`. The app has no server.

## Install

**On the iPhone:** open [aitela3d.github.io/facet](https://aitela3d.github.io/facet/) in Safari → **Share** → **Add to Home Screen**.

**On the Mac** (Apple silicon, macOS 14 or later):

1. Download **[Facet.dmg](https://github.com/aitela3d/facet/releases/latest/download/Facet.dmg)**, open it and drag **Facet** into **Applications**.
2. Open Facet. The app is free and not notarized by Apple, so the first time macOS stops it: click **Done**, then go to **System Settings → Privacy & Security** and click **Open Anyway**.

Or build it from source. You need Node.js and Xcode Command Line Tools.

```bash
cd app && npm ci && cd .. && scripts/build.sh
```

## По-русски

- **Таймер:** скрамблы случайного состояния, инспекция 15 с, +2 и DNF, режим этапов (крест, F2L, OLL, PLL).
- **Формулы:** 119 случаев F2L, OLL и PLL с картинками. Каждая формула проверена моделью кубика. С чего начинать, видно сразу.
- **Тренировка:** скорость рук и узнавание случаев, повторение по FSRS.
- **Статистика:** ao5, ao12, ao50, ao100, рекорды, графики.
- **Обучение:** короткие уроки и экзамены. Отдельный раздел для 2×2 и 4×4.
- **Синхронизация** через твой собственный приватный репозиторий на GitHub. Своего сервера у приложения нет.

**На iPhone:** открой [страницу приложения](https://aitela3d.github.io/facet/) в Safari → «Поделиться» → «На экран „Домой“». **На Mac:** скачай [Facet.dmg](https://github.com/aitela3d/facet/releases/latest/download/Facet.dmg), открой и перетащи Facet в «Программы». При первом запуске: «Готово» → «Системные настройки → Конфиденциальность и безопасность → Всё равно открыть».

## License

[MIT](LICENSE). Libraries and their licenses: [licenses.txt](app/public/licenses.txt).
