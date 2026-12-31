import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blog = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.string().default('工程'),
    tags: z.array(z.string()).default([]),
    cover: z.string().optional(),
    coverAlt: z.string().optional(),
    coverTheme: z
      .enum([
        'agent',
        'data-map',
        'context',
        'growth',
        'seo',
        'system',
        'notes',
        'stream',
        'git-session',
        'multimodal',
        'gateway',
        'memory',
        'orchestration',
        'sse-wire',
        'stream-ui',
        'api-compat',
        'bpe-cache',
        'constrained-json',
        'hybrid-search',
        'mcp-cli',
        'protocol-layers',
        'cdp-axtree',
        'pty-sandbox',
        'webhook-im',
        'ai-gateway-ops',
        'eval-pyramid',
        'eval-dataset',
        'eval-judge',
        'eval-trajectory',
        'eval-rag',
        'eval-redteam',
        'eval-cicd',
      ])
      .optional(),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
    series: z.string().optional(),
    seriesOrder: z.number().int().min(0).optional(),
    seriesStage: z.string().optional(),
  }),
});

export const collections = { blog };
