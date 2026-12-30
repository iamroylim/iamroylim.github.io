import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';
import rehypeSlug from 'rehype-slug';
import {
  rehypeCodeblockFrame,
  rehypeHeadingAnchor,
  rehypeTableScroll,
} from './src/lib/rehype-editorial.mjs';

const editorialLightTheme = {
  name: 'editorial-light',
  type: 'light',
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#1f2328',
  },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: '#6b7080', fontStyle: 'italic' },
    },
    {
      scope: [
        'keyword',
        'storage.type',
        'storage.modifier',
        'keyword.operator.expression',
        'keyword.operator.new',
        'keyword.control',
      ],
      settings: { foreground: '#d6246e' },
    },
    {
      scope: [
        'entity.name.function',
        'support.function',
        'meta.function-call',
        'entity.name.type',
        'support.type',
        'entity.name.class',
      ],
      settings: { foreground: '#7c3aed' },
    },
    {
      scope: ['string', 'string.quoted', 'string.template'],
      settings: { foreground: '#10994c' },
    },
    {
      scope: [
        'constant.numeric',
        'constant.language',
        'constant.character',
        'support.constant',
      ],
      settings: { foreground: '#4f46e5' },
    },
    {
      scope: ['entity.name.tag', 'support.class.component'],
      settings: { foreground: '#0f766e' },
    },
    {
      scope: ['entity.other.attribute-name', 'variable.other.property'],
      settings: { foreground: '#2b2b30' },
    },
    {
      scope: ['punctuation', 'meta.brace', 'keyword.operator'],
      settings: { foreground: '#6b7080' },
    },
  ],
};

export default defineConfig({
  site: 'https://iamroylim.github.io',
  integrations: [mdx(), sitemap()],
  markdown: {
    processor: unified({
      rehypePlugins: [
        rehypeSlug,
        rehypeHeadingAnchor,
        rehypeTableScroll,
        rehypeCodeblockFrame,
      ],
    }),
    shikiConfig: {
      theme: editorialLightTheme,
      wrap: false,
      transformers: [
        {
          name: 'codeblock-meta-title',
          pre(node) {
            const raw = this.options.meta?.__raw ?? '';
            const match = raw.match(/title="([^"]+)"/) ?? raw.match(/title='([^']+)'/);
            if (match?.[1]) {
              node.properties['data-title'] = match[1];
            }
            const lang = String(this.options.lang ?? '').toLowerCase();
            const lineCount = this.source ? this.source.trimEnd().split('\n').length : 0;
            if (lineCount >= 4 && !['text', 'plaintext', 'txt'].includes(lang)) {
              this.addClassToHast(node, 'has-lines');
            }
          },
        },
      ],
    },
  },
});
