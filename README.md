# CLI-tools [![lerna](https://img.shields.io/badge/maintained%20with-lerna-cc00ff.svg)](https://lerna.js.org/)

Common repository for general-purpose CLI utilities, published to npm and run via `npx`.

## Ручная публикация preview-пакетов

Откройте **Actions → Release preview → Run workflow**, выберите ветку с нужными изменениями и запустите workflow. Для проверки pull request выберите его исходную ветку в этом репозитории.

Точные версии появятся в **Actions → Release preview → Summary**. Установите нужный пакет по указанной версии, например `npm install @cloud-ru/cli-eds@<версия>`. Тег `@preview` указывает на последнюю preview-публикацию конкретного пакета и может перейти на сборку другого PR.

## Existing packages:

- [@cloud-ru/cli-eds](packages/eds/README.md) — npx-обёртка для [`eds`](https://github.com/cloud-ru/evolution-devservices-cli); установка в PATH: `npx -y @cloud-ru/cli-eds install`

## Development

```bash
pnpm install          # установить зависимости
pnpm run add-package  # создать новый пакет по шаблону
pnpm run build:packages
pnpm run test:unit
```
