import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'node_modules', 'scripts/**/*.cjs', 'scripts/crm-audit/**', 'scripts/mobile-qa-scanner.mjs']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-unused-vars': ['warn', { 
        argsIgnorePattern: '^_', 
        varsIgnorePattern: '^_', 
        caughtErrors: 'none' 
      }],
      // Context modules export their Provider plus the matching use*() hook — the standard pattern;
      // an edit there does a full reload instead of a hot swap, which is fine for providers.
      'react-refresh/only-export-components': ['warn', {
        allowConstantExport: true,
        allowExportNames: ['useAuth', 'useClientAuth', 'useCurrency', 'usePreferences', 'useProperties', 'useOptionalProperties', 'useUIModal']
      }],
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    // The scheduled jobs: nothing loads them before GitHub runs them, so a forgotten import stopped the reminders for days
    files: ['scripts/*.mjs'],
    languageOptions: { globals: globals.node },
    rules: { 'no-undef': 'error' },
  },
  {
    // Cypress specs run on Mocha + Chai with the cy/Cypress globals
    files: ['cypress/**/*.js'],
    languageOptions: {
      globals: { ...globals.mocha, cy: 'readonly', Cypress: 'readonly', expect: 'readonly', assert: 'readonly' },
    },
  },
  {
    // CRM design-system guard (UX audit DEF-14, 2026-09-26): ~600 hard-coded colours and ad-hoc
    // font sizes bypassed the theme tokens and caused the dark-mode and contrast failures.
    // Warn (not error) so existing code still builds; new code should use the tokens.
    files: ['src/components/crm/**/*.jsx', 'src/components/CrmAdminPanel.jsx', 'src/pages/CrmPage.jsx'],
    rules: {
      'no-restricted-syntax': ['warn',
        {
          // raw sizes only ('0.72rem', '11px', 12) — 'var(--crm-text-*)' is also a Literal and must pass
          selector: "Property[key.name='fontSize'][value.raw=/^['\"]?[\\d.]+(rem|px|em)?['\"]?$/]",
          message: "Use a CRM type token: fontSize: 'var(--crm-text-xs|sm|base|md|lg|xl|2xl)'."
        },
        {
          // any hex colour inside a colour/background/border style value — direct, in a ternary, or in a shorthand string
          selector: "Property[key.name=/^(color|background|backgroundColor|borderColor|border|borderTop|borderBottom|borderLeft|borderRight|borderInlineStart|borderInlineEnd|outline|boxShadow|fill|stroke)$/] Literal[value=/#[0-9a-fA-F]{3,8}\\b/]",
          message: "Use a theme token (var(--crm-ink), var(--crm-muted), var(--crm-card)…) so light and dark mode both work."
        },
        {
          // site-wide variables that don't switch with the CRM theme (navy text, fixed greys, fixed gold)
          selector: "Property[key.name=/^(color|background|backgroundColor|borderColor|border|borderTop|borderBottom|borderLeft|borderRight)$/] Literal[value=/var\\(--(primary|accent-gold|accent-gold-light|gold|gold-dark|gold-soft|text-primary|text-secondary|text-muted|emerald|emerald-bg|success|border-color|bg-card|bg-input|navy-[0-9]+)\\b/]",
          message: "Use a --crm-* token (ink, muted, accent-text, positive, line, card…): site variables don't follow the CRM dark theme."
        },
        {
          selector: "Property[key.name=/^(color|background|backgroundColor|borderColor|border|borderTop|borderBottom|borderLeft|borderRight)$/] TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}\\b/]",
          message: "Use a theme token (var(--crm-ink), var(--crm-muted), var(--crm-card)…) so light and dark mode both work."
        }
      ]
    }
  },
])
