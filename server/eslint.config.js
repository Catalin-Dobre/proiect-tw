import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default [
  { ignores: ['coverage/', 'node_modules/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    // Fișier fără extensie, citit de sequelize-cli; îl verificăm ca pe orice modul ES.
    files: ['.sequelizerc'],
  },
  // Ultimul: dezactivează regulile de formatare, de care se ocupă Prettier.
  prettier,
];
