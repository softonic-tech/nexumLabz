import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const compat = new FlatCompat({ baseDirectory: __dirname });

const eslintConfig = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", "postcss.config.mjs"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "next/link",
              message: "Import Link from '@/i18n/navigation' for locale-aware routing.",
            },
            {
              name: "next/navigation",
              importNames: ["redirect", "usePathname", "useRouter", "permanentRedirect"],
              message: "Import these from '@/i18n/navigation' for locale-aware routing.",
            },
          ],
        },
      ],
    },
  },
  {
    // The navigation module itself re-exports from next-intl, not next/* — and
    // notFound/other non-navigation helpers from next/navigation stay allowed elsewhere.
    files: ["src/i18n/navigation.ts"],
    rules: { "no-restricted-imports": "off" },
  },
];

export default eslintConfig;
