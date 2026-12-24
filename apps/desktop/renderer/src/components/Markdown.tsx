import { useMemo } from 'react';
import { parseInline, parseMarkdown } from '../lib/markdown.ts';
import { CodeCard } from './CodeCard.tsx';

function Inline({ text }: { text: string }) {
  return parseInline(text).map((part, index) =>
    part.kind === 'code' ? (
      <code key={index} className="rounded-sm bg-well px-1 py-0.5 font-mono text-xs">
        {part.text}
      </code>
    ) : part.kind === 'strong' ? (
      <strong key={index} className="font-medium text-ink">
        {part.text}
      </strong>
    ) : (
      part.text
    ),
  );
}

/** An agent's answer. Links are shown as text, because the page never opens another address. */
export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="text-base break-words">
      {blocks.map((block, index) => {
        // Space does the grouping: list items sit close together, blocks further apart.
        const gap = index === 0 ? '' : block.kind === 'item' && blocks[index - 1]?.kind === 'item' ? 'mt-1' : 'mt-3';
        switch (block.kind) {
          case 'heading':
            return (
              <h3 key={index} className={`font-medium ${index === 0 ? '' : 'mt-5'}`}>
                <Inline text={block.text} />
              </h3>
            );
          case 'paragraph':
            return (
              <p key={index} className={`whitespace-pre-wrap ${gap}`}>
                <Inline text={block.text} />
              </p>
            );
          case 'item':
            return (
              <div key={index} className={`flex gap-2 ${gap}`} style={{ paddingLeft: block.depth * 20 }}>
                <span className="min-w-4 shrink-0 text-dim">{block.marker}</span>
                <p className="min-w-0 whitespace-pre-wrap">
                  <Inline text={block.text} />
                </p>
              </div>
            );
          case 'code':
            return (
              <div key={index} className={gap}>
                <CodeCard action="Code" path={block.path} language={block.language} code={block.code} />
              </div>
            );
          case 'table':
            return (
              <pre
                key={index}
                tabIndex={0}
                aria-label="Table"
                className={`overflow-x-auto rounded-md bg-well px-3.5 py-3 font-mono text-xs leading-5 ${gap}`}
              >
                {block.text}
              </pre>
            );
          case 'rule':
            return <hr key={index} className="my-5 border-line" />;
        }
      })}
    </div>
  );
}
