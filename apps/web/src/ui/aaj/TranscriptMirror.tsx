import React from 'react';
import type { ParsedDeal } from '@parchi/core';
import type { Dict } from '../../i18n/index.js';

interface TranscriptMirrorProps {
  rawText: string;
  parsed: ParsedDeal | null;
  dict: Dict;
}

export const TranscriptMirror = React.memo(function TranscriptMirror({
  rawText,
  parsed,
  dict,
}: TranscriptMirrorProps) {
  if (!rawText.trim()) {
    return null;
  }

  const spans = parsed?.spans ?? [];
  const fragments: React.ReactNode[] = [];
  let cursor = 0;

  spans.forEach((sp, idx) => {
    if (sp.start < cursor) return;
    if (sp.start > cursor) {
      fragments.push(<span key={`gap_${idx}`}>{rawText.slice(cursor, sp.start)}</span>);
    }
    const cls =
      sp.kind === 'matched'
        ? 'span-matched'
        : sp.kind === 'fuzzy'
          ? 'span-fuzzy'
          : 'span-unparsed';
    fragments.push(
      <span key={`sp_${idx}`} className={cls} title={sp.slot ?? sp.kind}>
        {rawText.slice(sp.start, sp.end)}
      </span>,
    );
    cursor = sp.end;
  });

  if (cursor < rawText.length) {
    fragments.push(<span key="tail">{rawText.slice(cursor)}</span>);
  }

  return (
    <div>
      <div className="transcript-mirror" aria-label="Parsed transcript">
        {fragments}
      </div>

      {parsed && (
        <div className="parse-summary">
          <div>
            <strong>{dict.aaj.understood}:</strong>{' '}
            {parsed.matchedCategories.length > 0 ? parsed.matchedCategories.join(', ') : '—'}
          </div>
          <div className="unparsed-chips">
            <strong>{dict.aaj.notUnderstood}:</strong>
            {parsed.unparsedTokens.length === 0 ? (
              <span>—</span>
            ) : (
              parsed.unparsedTokens.map((u, i) => (
                <span key={`${u.start}_${i}`} className="unparsed-chip">
                  {u.text}
                </span>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
});
