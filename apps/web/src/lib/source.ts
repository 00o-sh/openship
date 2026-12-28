import { defineDocs } from "fumadocs-mdx/macro";
import { pageSchema } from "fumadocs-core/source/schema";
import { z } from "zod";
import type { MDXComponents } from "mdx/types";
import { loader } from "fumadocs-core/source";
import { APP_LOCALES } from "@repo/core/locale";
import { createElement } from "react";
import { Icon, isIconName } from "@repo/ui/icons";

const docs = defineDocs({
  dir: "content/docs",
  // A component per page, so `pageToMarkdown` can give our own components a Markdown form.
  docs: { async: false, postprocess: { includeProcessedMarkdown: { output: "function" } } },
});

const resources = defineDocs({
  dir: "content/resources",
  docs: {
    async: false,
    postprocess: { includeProcessedMarkdown: { output: "string" } },
    schema: pageSchema.extend({
      date: z.string().optional(),
      category: z.string().optional(),
      author: z.string().optional(),
      imageAlt: z.string().min(1),
      featured: z.boolean().optional(),
    }),
  },
});

export const docsSource = loader({
  baseUrl: "/docs",
  source: docs.toFumadocsSource(),
  icon: (name) => (name && isIconName(name) ? createElement(Icon, { name, size: 18 }) : undefined),
});

export const blogSource = loader({
  baseUrl: "/blog",
  i18n: { defaultLanguage: "en", languages: [...APP_LOCALES] },
  source: resources.toFumadocsSource(),
});

export interface DocFrontmatter {
  title: string;
  description?: string;
  body: React.ComponentType<{ components?: MDXComponents }>;
  toc: unknown;
}
