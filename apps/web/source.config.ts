import { defineConfig } from "fumadocs-mdx/config";
import { remarkSearchCards } from "./src/lib/docs-search";

// Collections live in src/lib/source.ts; this file holds the options they share.
export default defineConfig({
  mdxOptions: {
    remarkPlugins: [remarkSearchCards],
    // Keep public image URLs in Markdown. Fumadocs still measures the local files for HTML.
    remarkImageOptions: { useImport: false, external: false },
    rehypeCodeOptions: {
      themes: { light: "github-light-high-contrast", dark: "github-dark-high-contrast" },
    },
  },
});
