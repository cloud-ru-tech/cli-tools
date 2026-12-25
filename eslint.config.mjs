import monorepoEslintConfig from '@cloud-ru/eslint-config/monorepo';

export default [
  ...monorepoEslintConfig,
  {
    // В CLI-пакетах React не используется, фиксируем версию, чтобы не включать
    // автоопределение и предупреждение eslint-plugin-react об отсутствии react.
    settings: { react: { version: '18.2.0' } },
  },
  {
    // CLI-пакеты пишут в консоль по своей природе,
    // cli-eds — ещё и в installer/install (прогресс и предупреждения).
    files: [
      'packages/*/src/cli.ts',
      'packages/eds/src/install.ts',
      'packages/eds/src/installer.ts',
      'packages/eds/src/install-command.ts',
    ],
    rules: { 'no-console': 'off' },
  },
  {
    // Совмещённый postinstall-шим cli-eds написан на plain CJS намеренно:
    // он должен работать до сборки и без транспилятора.
    files: ['packages/eds/scripts/*.cjs'],
    rules: {
      '@typescript-eslint/no-var-requires': 'off',
      'import/no-dynamic-require': 'off',
    },
  },
];
