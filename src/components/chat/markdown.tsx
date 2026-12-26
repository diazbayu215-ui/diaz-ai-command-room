'use client';

import { memo, useRef, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CopyButton } from '@/components/ui/copy-button';
import { closeOpenMarks, splitBlocks } from './markdown-blocks';

function CodeBlock({ children }: { children?: ReactNode }) {
  const code = useRef<HTMLPreElement>(null);
  return (
    <div className="relative rounded-xl border border-line bg-bg">
      <pre ref={code} tabIndex={0} className="pr-12">
        {children}
      </pre>
      <CopyButton label="Salin kode" text={() => code.current?.textContent ?? ''} className="absolute right-0.5 top-0.5" />
    </div>
  );
}

function ExternalLink({ href, children }: { href?: string; children?: ReactNode }) {
  // Addresses with a dangerous scheme arrive here already emptied.
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** Headings of an answer sit below the heading of the message they belong to. */
const COMPONENTS: Components = {
  a: ExternalLink,
  // Loading a picture would tell its server that Diaz is reading this, so it stays a link.
  img: ({ src, alt }) => <ExternalLink href={typeof src === 'string' ? src : undefined}>{alt || 'Gambar'}</ExternalLink>,
  pre: CodeBlock,
  table: ({ children }) => (
    <div role="group" aria-label="Tabel, geser untuk melihat semua kolom" tabIndex={0} className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
  h1: 'h3',
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
  h5: 'h6',
};
const PLUGINS = [remarkGfm];

const Block = memo(function Block({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS}>
      {text}
    </ReactMarkdown>
  );
});

/** Draws an answer. HTML inside it is shown as plain text, never executed. */
export const Markdown = memo(function Markdown({ text, growing = false }: { text: string; growing?: boolean }) {
  const blocks = splitBlocks(text);
  return (
    <div className="md">
      {blocks.map((block, index) => (
        <Block key={index} text={growing && index === blocks.length - 1 ? closeOpenMarks(block) : block} />
      ))}
    </div>
  );
});
