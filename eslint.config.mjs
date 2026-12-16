import monorepoEslintConfig from '@cloud-ru/eslint-config/monorepo';

export default [
  ...monorepoEslintConfig,
  {
    // В CLI-пакетах React не используется, фиксируем версию, чтобы не включать
    // автоопределение и предупреждение eslint-plugin-react об отсутствии react.
    settings: { react: { version: '18.2.0' } },
  },
  {
    files: ['packages/*/src/cli.ts'],
    rules: { 'no-console': 'off' },
  },
];
