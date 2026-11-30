const config = {
  "**/*.{ts?(x),mts}": () => "tsc -p tsconfig.prod.json --noEmit",
  "*.{js,jsx,mjs,cjs,ts,tsx,mts}": [
    "node --run lint:file",
    // Solo unitarios: los e2e necesitan Postgres levantado y no deben bloquear el commit
    "vitest related --run --config vitest.config.unit.ts",
  ],
  "*.{md,json}": "prettier --write",
  "*": "node --run typos",
  "*.{yml,yaml}": "node --run lint:yaml",
};

export default config;
