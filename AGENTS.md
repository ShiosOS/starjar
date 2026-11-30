# Our Points — Engineering Rules

- Run `pnpm check` before every commit (`typecheck`, `lint`, `format:check`, `test`, `build`).
- Architecture follows DDD + Hexagonal layers enforced mechanically by `eslint.config.ts`:
  - `src/domain/`: pure TypeScript only, zero external imports.
  - `src/application/`: depends only on `domain` and `application`.
  - `src/infrastructure/`: adapters for Cloudflare Workers, SQLite DO, Web Crypto, and sync.
  - `src/presentation/`: Vue 3 PWA (`bootstrap/` is the sole composition root; `watch`/`watchEffect` and `v-html` are banned in UI files).
- Style with Tailwind CSS v4 semantic `@theme` tokens (`bg-surface-card`, `text-ink`, `bg-accent`, etc.) and small reusable primitives under `src/presentation/components/ui/`—avoid hardcoded palette utility soups or magic arbitrary values.
- Follow Outside-In BDD + TDD: write failing Given/When/Then acceptance and domain unit tests before implementation.
- Whenever a recurring mistake appears, encode the fix as a type, ESLint rule, or test rather than adding prose here.
