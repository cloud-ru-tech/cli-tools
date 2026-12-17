# `@cloud-ru/cli-eds`

> Установка: `npm i @cloud-ru/cli-eds` (или без установки: `npx -y @cloud-ru/cli-eds@latest`)
>
> Запуск: `npx @cloud-ru/cli-eds <команда>`

npm-обёртка для [`eds`](https://github.com/cloud-ru/evolution-devservices-cli) —
CLI для developer tools cloud.ru. Пакет не содержит бинарник: он скачивает
официальный бинарник для твоей ОС/архитектуры из последнего GitHub Release и
сверяет его SHA-256 с `checksums.txt` релиза.

Требуется Node.js 18+.

## Usage

```bash
npx -y @cloud-ru/cli-eds@latest version
npx -y @cloud-ru/cli-eds@latest repo list
```

## Как это работает

- `postinstall` сразу скачивает бинарник в `.cache/` внутри пакета.
- При каждом запуске лаунчер раз в сутки проверяет последний релиз
  (`releases/latest`) и при необходимости обновляет бинарник. Проверка не
  блокирует работу при недоступной сети: используется уже установленный бинарник.
- Если `postinstall` не выполнялся (например, pnpm 10 по умолчанию блокирует
  install-скрипты зависимостей или установка шла с `--ignore-scripts`), бинарник
  будет скачан при первом запуске.

Поддерживаемые платформы: Linux, macOS, Windows (amd64/arm64; Windows — amd64).

## Переменные окружения

- `EDS_VERSION` — зафиксировать версию `eds` (например, `0.4.0`), вместо
  последнего релиза.
- `EDS_NO_UPDATE_CHECK=1` — не проверять обновления при запуске (если бинарника
  ещё нет, он будет скачан).

## Ссылки

- [Репозиторий `eds`](https://github.com/cloud-ru/evolution-devservices-cli)
- [Standalone installer](https://github.com/cloud-ru/evolution-devservices-cli#installation)
