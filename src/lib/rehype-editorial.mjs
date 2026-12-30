import { visit } from 'unist-util-visit';

const LANG_LABELS = {
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  go: 'Go',
  golang: 'Go',
  py: 'Python',
  python: 'Python',
  sh: 'Shell',
  bash: 'Shell',
  zsh: 'Shell',
  shell: 'Shell',
  yaml: 'YAML',
  yml: 'YAML',
  json: 'JSON',
  jsonc: 'JSON',
  sql: 'SQL',
  md: 'Markdown',
  markdown: 'Markdown',
  mdx: 'MDX',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  toml: 'TOML',
  diff: 'Diff',
  dockerfile: 'Dockerfile',
  docker: 'Dockerfile',
  graphql: 'GraphQL',
  rust: 'Rust',
  rs: 'Rust',
  plaintext: 'Text',
  text: 'Text',
  txt: 'Text',
};

function formatLanguageLabel(raw) {
  if (!raw) return 'Code';
  const key = String(raw).toLowerCase().trim();
  if (LANG_LABELS[key]) return LANG_LABELS[key];
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Append clickable `#` anchor links to h2 and h3 headings that have an id.
 */
export function rehypeHeadingAnchor() {
  return (tree) => {
    visit(tree, 'element', (node) => {
      if ((node.tagName !== 'h2' && node.tagName !== 'h3') || !node.properties?.id) {
        return;
      }
      const id = String(node.properties.id);
      const alreadyHasAnchor = node.children?.some(
        (child) =>
          child.type === 'element' &&
          child.tagName === 'a' &&
          Array.isArray(child.properties?.className) &&
          child.properties.className.includes('anchor')
      );
      if (alreadyHasAnchor) return;

      node.children.push({
        type: 'element',
        tagName: 'a',
        properties: {
          className: ['anchor'],
          href: `#${id}`,
          ariaLabel: '复制章节链接',
        },
        children: [{ type: 'text', value: '#' }],
      });
    });
  };
}

/**
 * Wrap markdown tables in a horizontally scrollable container for narrow viewports.
 */
export function rehypeTableScroll() {
  return (tree) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'table' || !parent || typeof index !== 'number') {
        return;
      }
      if (
        parent.type === 'element' &&
        Array.isArray(parent.properties?.className) &&
        parent.properties.className.includes('table-scroll')
      ) {
        return;
      }
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['table-scroll'] },
        children: [node],
      };
    });
  };
}

/**
 * Wrap fenced code blocks in the editorial `.codeblock` frame with language label and copy button.
 */
export function rehypeCodeblockFrame() {
  return (tree) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'pre' || !parent || typeof index !== 'number') {
        return;
      }
      if (
        parent.type === 'element' &&
        Array.isArray(parent.properties?.className) &&
        parent.properties.className.includes('codeblock')
      ) {
        return;
      }

      let rawLang = node.properties?.dataLanguage || node.properties?.['data-language'];
      const rawTitle = node.properties?.dataTitle || node.properties?.['data-title'];
      const codeChild = node.children?.find(
        (c) => c.type === 'element' && c.tagName === 'code'
      );
      if (!rawLang && codeChild) {
        const classNames = codeChild.properties?.className;
        if (Array.isArray(classNames)) {
          const langClass = classNames.find((c) => String(c).startsWith('language-'));
          if (langClass) {
            rawLang = String(langClass).replace(/^language-/, '');
          }
        }
      }

      // Let the editorial code surface shine through without Shiki's inline background-color
      if (typeof node.properties?.style === 'string') {
        node.properties.style = node.properties.style
          .replace(/background-color\s*:[^;]+;?/gi, '')
          .replace(/overflow-x\s*:[^;]+;?/gi, '')
          .trim();
      }

      const langLabel = formatLanguageLabel(rawLang);
      const headLeftChildren = [
        {
          type: 'element',
          tagName: 'span',
          properties: { className: ['cb-dots'], ariaHidden: 'true' },
          children: [
            { type: 'element', tagName: 'i', properties: {}, children: [] },
            { type: 'element', tagName: 'i', properties: {}, children: [] },
            { type: 'element', tagName: 'i', properties: {}, children: [] },
          ],
        },
        ...(rawTitle
          ? [
              {
                type: 'element',
                tagName: 'span',
                properties: { className: ['cb-title'] },
                children: [{ type: 'text', value: String(rawTitle) }],
              },
            ]
          : []),
      ];

      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['codeblock', 'is-wrapped'] },
        children: [
          {
            type: 'element',
            tagName: 'div',
            properties: { className: ['cb-head'] },
            children: [
              {
                type: 'element',
                tagName: 'div',
                properties: { className: ['cb-meta'] },
                children: headLeftChildren,
              },
              {
                type: 'element',
                tagName: 'div',
                properties: { className: ['cb-tools'] },
                children: [
                  {
                    type: 'element',
                    tagName: 'span',
                    properties: { className: ['cb-lang'] },
                    children: [{ type: 'text', value: langLabel }],
                  },
                  {
                    type: 'element',
                    tagName: 'button',
                    properties: {
                      className: ['cb-wrap', 'is-active'],
                      type: 'button',
                      ariaPressed: 'true',
                      ariaLabel: '切换代码自动换行',
                    },
                    children: [{ type: 'text', value: '换行' }],
                  },
                  {
                    type: 'element',
                    tagName: 'button',
                    properties: {
                      className: ['cb-copy'],
                      type: 'button',
                      ariaLabel: '复制代码',
                    },
                    children: [{ type: 'text', value: '复制' }],
                  },
                ],
              },
            ],
          },
          node,
        ],
      };
    });
  };
}
