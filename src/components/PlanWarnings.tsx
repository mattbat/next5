import { useState } from 'react';
import type { Warning } from '../engine';
import type { Game, Player } from '../data/types';
import { rollupWarnings, type WarningGroup, type WarningSegmentRef } from '../domain/warnings';

export interface PlanWarningsProps {
  warnings: Warning[];
  game: Game;
  roster: Player[];
  names: Map<string, string>;
  /** Jump to a segment on the Plan screen. Collapses the rollup after jumping. */
  onJumpSegment?: (segment: number) => void;
  /** Turn off Balance skill for this game without discarding the current lineups. */
  onDisableBalanceSkill?: () => void;
  /** Generate a fresh shuffle of the plan. */
  onShuffle?: () => void;
  /** Clear all locks and rebuild the plan. */
  onClearLocks?: () => void;
  /** Open the team's Roster tab to adjust positions or skill levels. */
  onOpenRoster?: () => void;
  /** Link to Game setup. */
  setupHref?: string;
}

/**
 * Collapsible "Heads up" rollup for plan warnings. Collapsed by default to a
 * single compact line so unavoidable warnings never bury the lineup, and
 * expands on tap to show grouped explanations and direct actions.
 */
export function PlanWarnings({
  warnings,
  game,
  roster,
  names,
  onJumpSegment,
  onDisableBalanceSkill,
  onShuffle,
  onClearLocks,
  onOpenRoster,
  setupHref,
}: PlanWarningsProps) {
  const [open, setOpen] = useState(false);
  const rollup = rollupWarnings(warnings, game, roster, names);
  if (rollup.count === 0) return null;

  const jump = (segment: number) => {
    setOpen(false);
    onJumpSegment?.(segment);
  };

  const renderSegments = (segments: WarningSegmentRef[]) => {
    if (!onJumpSegment || segments.length === 0) return null;
    return (
      <div className="warning-segments" role="group" aria-label="Jump to flagged segment">
        {segments.map((s) => (
          <button key={s.segment} type="button" className="warning-chip" onClick={() => jump(s.segment)}>
            {s.label}
          </button>
        ))}
      </div>
    );
  };

  const renderGroup = (group: WarningGroup) => {
    switch (group.kind) {
      case 'equal-time':
        return (
          <li key="equal-time" className="warning-group">
            <p className="warning-summary">{group.summary}</p>
            <p className="warning-detail">{group.detail}</p>
            {group.cause === 'locks' && renderSegments(group.lockedSegments)}
            {((group.cause === 'locks' && onClearLocks) ||
              (group.cause === 'positions' && (onOpenRoster || setupHref))) && (
              <div className="warning-actions">
                {group.cause === 'locks' && onClearLocks && (
                  <button type="button" className="warning-action" onClick={onClearLocks}>
                    Clear locks
                  </button>
                )}
                {group.cause === 'positions' && onOpenRoster && (
                  <button type="button" className="warning-action" onClick={onOpenRoster}>
                    Edit roster
                  </button>
                )}
                {group.cause === 'positions' && setupHref && (
                  <a className="warning-action" href={setupHref}>
                    Game setup
                  </a>
                )}
              </div>
            )}
          </li>
        );

      case 'bench-streak': {
        const uniqueStarts: WarningSegmentRef[] = [];
        const seen = new Set<number>();
        for (const item of group.items) {
          if (seen.has(item.segment)) continue;
          seen.add(item.segment);
          uniqueStarts.push({ segment: item.segment, label: item.segmentLabel });
        }
        return (
          <li key="bench-streak" className="warning-group">
            <p className="warning-summary">{group.summary}</p>
            {group.items.length > 1 && (
              <ul className="warning-sublist">
                {group.items.map((item, i) => (
                  <li key={`${item.playerName}-${item.segment}-${i}`}>
                    {item.playerName}: {item.length} in a row from {item.segmentLabel} (limit {item.limit})
                  </li>
                ))}
              </ul>
            )}
            <p className="warning-detail">{group.detail}</p>
            {renderSegments(uniqueStarts)}
            {onShuffle && (
              <div className="warning-actions">
                <button type="button" className="warning-action" onClick={onShuffle}>
                  ↻ Shuffle
                </button>
              </div>
            )}
          </li>
        );
      }

      case 'skill-stack': {
        const jumpSegments = !group.allSegments
          ? group.segments
          : !group.rosterUnavoidable
            ? group.lockedSegments
            : [];
        const hasActions =
          Boolean(onDisableBalanceSkill) ||
          (group.rosterUnavoidable && Boolean(onOpenRoster)) ||
          (!group.rosterUnavoidable && Boolean(onShuffle));
        return (
          <li key="skill-stack" className="warning-group">
            <p className="warning-summary">{group.summary}</p>
            <p className="warning-detail">{group.detail}</p>
            {renderSegments(jumpSegments)}
            {hasActions && (
              <div className="warning-actions">
                {onDisableBalanceSkill && (
                  <button type="button" className="warning-action" onClick={onDisableBalanceSkill}>
                    Turn off Balance skill
                  </button>
                )}
                {group.rosterUnavoidable && onOpenRoster && (
                  <button type="button" className="warning-action" onClick={onOpenRoster}>
                    Edit roster ratings
                  </button>
                )}
                {!group.rosterUnavoidable && onShuffle && (
                  <button type="button" className="warning-action" onClick={onShuffle}>
                    ↻ Shuffle
                  </button>
                )}
              </div>
            )}
          </li>
        );
      }
    }
  };

  return (
    <aside className="warnings-rollup" aria-label="Heads up">
      <button
        type="button"
        className="warnings-toggle"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <span className="warnings-toggle-ico" aria-hidden="true">
          ⚠︎
        </span>
        <span className="warnings-toggle-text">{rollup.headline}</span>
        <span className="warnings-toggle-chev" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        <div className="warnings-body">
          <ul className="warnings-groups">{rollup.groups.map(renderGroup)}</ul>
        </div>
      )}
    </aside>
  );
}
