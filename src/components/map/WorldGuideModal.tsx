import React, { useMemo } from 'react';
import { BookOpen, Download, X } from 'lucide-react';
import { exportWorldReaderMarkdown } from '../../engine/mapChatContext';
import type { WorldState } from '../../engine/types';

interface WorldGuideModalProps {
  open: boolean;
  world: WorldState;
  onClose: () => void;
}

/**
 * Renders inline **bold**, *italic*, and `code` tokens safely as React nodes
 * without ever using raw HTML injection.
 */
function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-[#1f2226]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-[#2c2f33]/8 px-1 py-0.5 font-mono-num text-[11px] text-[#3c4045]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderSafeMarkdownBlocks(source: string): React.ReactNode[] {
  const lines = source.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={key++} className="my-5 border-[#2c2f33]/12" />);
      i++;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2]);
      if (level === 1) {
        blocks.push(
          <h1
            key={key++}
            className="mt-6 mb-2 text-2xl font-semibold text-[#1f2226]"
            style={{ fontFamily: "'Fraunces', serif" }}
          >
            {content}
          </h1>
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={key++}
            className="mt-5 mb-2 border-b border-[#2c2f33]/10 pb-1 text-lg font-semibold text-[#24272b]"
            style={{ fontFamily: "'Fraunces', serif" }}
          >
            {content}
          </h2>
        );
      } else if (level === 3) {
        blocks.push(
          <h3 key={key++} className="mt-4 mb-1.5 text-sm font-semibold text-[#2c2f33]">
            {content}
          </h3>
        );
      } else {
        blocks.push(
          <h4 key={key++} className="mt-3 mb-1 text-xs font-semibold uppercase tracking-wide text-[#644e2a]">
            {content}
          </h4>
        );
      }
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const headerCells = trimmed
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(
          lines[i]
            .trim()
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim())
        );
        i++;
      }
      blocks.push(
        <div key={key++} className="my-3 overflow-x-auto rounded-xl border border-[#2c2f33]/12">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#f1ebde]">
                {headerCells.map((h, ci) => (
                  <th
                    key={ci}
                    className="border-b border-[#2c2f33]/10 px-2.5 py-1.5 text-left font-semibold text-[#2c2f33]"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} className="border-b border-[#2c2f33]/6 last:border-b-0 bg-[#fbf9f4]">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 align-top text-[#3c4045]">
                      {renderInline(cell)}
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
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="my-3 border-l-2 border-[#8c7042]/60 bg-[#f4efe4]/60 px-3 py-2 text-xs italic text-[#4a4e53]"
        >
          {renderInline(quoteLines.join(' '))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="my-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-[#33373b]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={key++} className="my-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-[#33373b]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^---+$/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !lines[i].trim().startsWith('|')
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <p key={key++} className="my-2 text-xs leading-relaxed text-[#33373b]">
        {renderInline(paraLines.join(' '))}
      </p>
    );
  }

  return blocks;
}

export const WorldGuideModal: React.FC<WorldGuideModalProps> = ({ open, world, onClose }) => {
  const guideAge = useMemo(
    () => world.ages.find((a) => a.id === 'age-guide'),
    [world.ages]
  );

  const renderedBlocks = useMemo(() => {
    const raw = (guideAge?.meta?.notes || '').trim();
    if (!raw) return null;
    return renderSafeMarkdownBlocks(raw);
  }, [guideAge?.meta?.notes]);

  if (!open) return null;

  const handleDownload = () => {
    const md = exportWorldReaderMarkdown(world);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = world.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'world';
    a.download = `${slug}-reader.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c1f22]/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-panel flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#2c2f33]/16 bg-[#faf7f0] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#2c2f33]/10 px-6 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="h-5 w-5 shrink-0 text-[#8c7042]" />
            <div className="min-w-0">
              <h2
                className="truncate text-lg font-semibold text-[#1f2226]"
                style={{ fontFamily: "'Fraunces', serif" }}
              >
                {world.title} — World Guide
              </h2>
              {world.description && (
                <p className="truncate text-xs text-[#64696e]">{world.description}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-medium text-[#f6f3ec] hover:bg-[#3f444a] transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Reader Copy (.md)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-[#6d7175] hover:bg-[#2c2f33]/8 hover:text-[#24272b]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {renderedBlocks ? (
            <div className="max-w-none">{renderedBlocks}</div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#2c2f33]/18 p-6 text-center text-xs text-[#6d7175]">
              This world does not have a World Guide page yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
