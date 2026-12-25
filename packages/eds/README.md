# `@cloud-ru/cli-eds`

npm-обёртка для [`eds`](https://github.com/cloud-ru/evolution-devservices-cli) —
CLI для developer tools cloud.ru. Пакет не содержит бинарник: он скачивает
официальный бинарник для твоей ОС/архитектуры из последнего GitHub Release и
сверяет его SHA-256 с `checksums.txt` релиза.

Требуется Node.js 18+.

## Установка в PATH

```bash
npx -y @cloud-ru/cli-eds install
```

Команда скачивает проверенный бинарник и кладёт его в `~/.local/bin/eds`
(на Windows — `eds.exe`). Если этой папки нет в `PATH`, команда подскажет, как
её добавить. После установки `eds` можно запускать напрямую:

```bash
eds version
```

Опции:

- `-b, --bin-dir <dir>` — папка установки (по умолчанию `$EDS_BIN_DIR` или
  `~/.local/bin`);
- `-h, --help` — справка по команде.

## Запуск без установки

```bash
npx -y @cloud-ru/cli-eds@latest version
npx -y @cloud-ru/cli-eds@latest repo list
```

## Как это работает

- `postinstall` сразу скачивает бинарник в `.cache/` внутри пакета.
- При каждом запуске лаунчер раз в сутки проверяет последний релиз
  (`releases/latest`) и при необходимости обновляет бинарник. Проверка не
  блокирует работу при недоступной сети: используется уже установленный бинарник.
- Команда `install` проверяет последний релиз без учёта суточного кэша и
  копирует проверенный бинарник в папку из `PATH`.
- Если `postinstall` не выполнялся (например, pnpm 10 по умолчанию блокирует
  install-скрипты зависимостей или установка шла с `--ignore-scripts`), бинарник
  будет скачан при первом запуске.

Поддерживаемые платформы: Linux, macOS, Windows (amd64/arm64; Windows — amd64).

## Переменные окружения

- `EDS_BIN_DIR` — папка для команды `install` (по умолчанию `~/.local/bin`).
- `EDS_VERSION` — зафиксировать версию `eds` (например, `0.4.0`), вместо
  последнего релиза.
- `EDS_NO_UPDATE_CHECK=1` — не проверять обновления при запуске (если бинарника
  ещё нет, он будет скачан).

## Ссылки

- [Репозиторий `eds`](https://github.com/cloud-ru/evolution-devservices-cli)
- [Standalone installer](https://github.com/cloud-ru/evolution-devservices-cli#installation)
