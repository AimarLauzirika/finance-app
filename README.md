# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```

## Purchase invoice storage

To prepare Supabase for purchase invoices, run [`supabase/purchase-invoices.sql`](./supabase/purchase-invoices.sql) in the Supabase SQL Editor. It creates a private Storage bucket and metadata table, links invoice records to `my_accounts`, and marks only accounts created after the migration as requiring a receipt. Existing account rows remain exempt.

On the Balance page, pending receipts appear with an assignment button. Choose an already uploaded invoice or upload a PDF/image; the same invoice can be reused for multiple accounts.

The Accounts form can add up to five accounts in one batch, share one invoice across the batch, and splits the entered total cost into cent-exact per-account amounts.

Use Edit on an account in Accounts to replace its assigned invoice. After the new invoice is assigned, the previous file is deleted from Storage and its metadata is removed only if no other account references it. Unassigned invoices are listed on Balance for review and deletion; the app checks references again before deleting.

ActiveAccounts' Operativa mode displays read-only NQ parameters for evaluation accounts (e1/e2/e3), using three contracts when `accounts.initial_balance` is $100,000 and two otherwise, plus USD TP/SL values. TP is `min(Target - Balance + 20, e_target_usd * e_consistency_pct / 100)` when a consistency limit is configured. SL is `e_ddd_usd` when `e_ddd_soft_breach` is true, `e_ddd_usd - (100 * contract count)` when it is not true, or `Balance - MDD + 500` when no `e_ddd_usd` is configured. The quarterly NQ contract is selected by calendar, rolling eight days before the third Friday expiration; this is a date-based estimate, not a live volume-based rollover. No orders are submitted by this feature.

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])
```
