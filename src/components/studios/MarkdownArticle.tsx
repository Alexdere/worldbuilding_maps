import React from 'react';

interface MarkdownArticleProps {
  content: string;
  className?: string;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  // Matches **bold**, *italic*, `code`, or standalone provenance tags (P) / (C)
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\(P\)|\(C\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-[#1f2226]">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic">
          {tok.slice(1, -1)}
        </em>
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-[#2c2f33]/8 px-1.5 py-0.5 font-mono text-[11px] text-[#2c2f33]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok === '(P)') {
      parts.push(
        <span
          key={`${keyPrefix}-p-${idx++}`}
          title="Older project files (mixed authorship)"
          className="mx-0.5 inline-block rounded border border-[#2f5b69]/30 bg-[#2f5b69]/10 px-1 py-0 align-baseline font-mono text-[10px] font-semibold text-[#224753]"
        >
          P
        </span>
      );
    } else if (tok === '(C)') {
      parts.push(
        <span
          key={`${keyPrefix}-cl-${idx++}`}
          title="Claude's placement / addition (unconfirmed)"
          className="mx-0.5 inline-block rounded border border-[#8c7042]/35 bg-[#c99f57]/16 px-1 py-0 align-baseline font-mono text-[10px] font-semibold text-[#5e4a28]"
        >
          C
        </span>
      );
    }
    lastIndex = match.index + tok.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed);
}

/**
 * Pure React Markdown renderer (no raw HTML injection).
 * Renders headings, paragraphs, GFM tables, lists, blockquotes, code blocks,
 * horizontal rules, and subtle (P)/(C) provenance tags.
 */
export const MarkdownArticle: React.FC<MarkdownArticleProps> = ({ content, className = '' }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trimEnd();

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={`pre-${i}`}
          className="my-3 overflow-x-auto rounded-xl border border-[#2c2f33]/12 bg-[#f1ebde] p-3 font-mono text-[11.5px] leading-relaxed text-[#2c2f33]"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${i}`} className="my-5 border-[#2c2f33]/12" />);
      i++;
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].replace(/\\([.])/g, '$1');
      if (level === 1) {
        blocks.push(
          <h1
            key={`h1-${i}`}
            className="mb-3 mt-1 font-display text-[26px] font-semibold leading-tight text-[#1f2226]"
          >
            {renderInline(text, `h1-${i}`)}
          </h1>
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={`h2-${i}`}
            className="mb-2.5 mt-7 border-b border-[#2c2f33]/12 pb-1.5 font-display text-[19px] font-semibold text-[#1f2226]"
          >
            {renderInline(text, `h2-${i}`)}
          </h2>
        );
      } else if (level === 3) {
        blocks.push(
          <h3
            key={`h3-${i}`}
            className="mb-1.5 mt-5 font-display text-[15px] font-semibold text-[#2c2f33]"
          >
            {renderInline(text, `h3-${i}`)}
          </h3>
        );
      } else {
        blocks.push(
          <h4
            key={`h4-${i}`}
            className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wider text-[#555a5f]"
          >
            {renderInline(text, `h4-${i}`)}
          </h4>
        );
      }
      i++;
      continue;
    }

    // Table
    if (line.includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
      const headerCells = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-4 overflow-x-auto rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/70"
        >
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[#2c2f33]/12 bg-[#f1ebde]/70">
                {headerCells.map((cell, ci) => (
                  <th
                    key={`th-${ci}`}
                    className="px-3 py-2 font-semibold text-[#2c2f33]"
                  >
                    {renderInline(cell, `th-${i}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={`tr-${ri}`}
                  className="border-b border-[#2c2f33]/8 last:border-b-0"
                >
                  {headerCells.map((_, ci) => (
                    <td
                      key={`td-${ci}`}
                      className="px-3 py-2 align-top leading-relaxed text-[#33373b]"
                    >
                      {renderInline(row[ci] || '', `td-${i}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-3 border-l-2 border-[#8c7042]/60 bg-[#f6f1e6]/70 py-2 pl-3.5 pr-3 text-[13px] italic leading-relaxed text-[#4a4e53]"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi} className={qi > 0 ? 'mt-1.5' : ''}>
              {renderInline(ql, `bq-${i}-${qi}`)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2.5 space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-[#33373b] list-disc marker:text-[#8c7042]">
          {items.map((item, ii) => (
            <li key={ii}>{renderInline(item, `ul-${i}-${ii}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-2.5 space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-[#33373b] list-decimal marker:text-[#8c7042] marker:font-mono marker:text-xs">
          {items.map((item, ii) => (
            <li key={ii}>{renderInline(item, `ol-${i}-${ii}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (join consecutive non-special lines)
    const paraLines: string[] = [line.trim()];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !lines[i].trim().startsWith('```') &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    const paraText = paraLines.join(' ').replace(/\\([.])/g, '$1');
    blocks.push(
      <p
        key={`p-${i}`}
        className="my-2.5 text-[13.5px] leading-[1.68] text-[#33373b]"
      >
        {renderInline(paraText, `p-${i}`)}
      </p>
    );
  }

  return <article className={`max-w-[78ch] ${className}`}>{blocks}</article>;
};
