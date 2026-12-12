import { useEffect, useMemo, useState } from 'react';
import {
  setPracticePlayCardPlayers,
  togglePracticePlayCardPlayer,
  updatePracticePlayCards,
} from '../data/repo';
import type { Player, Practice, Team } from '../data/types';
import { practiceBaseLineup, practiceCardLineup } from '../domain/playCards';
import { shortPlayerName } from '../domain/playerName';
import { PlayCardsModal } from './PlayCardsModal';
import { Jersey, PositionChips, Sheet } from './ui';

interface PracticePlayCardsProps {
  practice: Practice;
  team: Team;
  roster: Player[];
  drillTitle: string;
  onClose: () => void;
}

/**
 * Shared Play Cards deck for a live practice (Offense, Defense, Inbounding Stack).
 * Defaults to generic Guard / Forward / Center circles adapted to the active
 * formation, with a Players sheet to assign up to 5 players or quick-fill from
 * scrimmage Team A / Team B.
 */
export function PracticePlayCards({ practice, team, roster, drillTitle, onClose }: PracticePlayCardsProps) {
  const [pickingPlayers, setPickingPlayers] = useState(false);

  const byId = useMemo(() => new Map(roster.map((p) => [p.id, p])), [roster]);
  const selectedIds = useMemo(
    () => (practice.playCards?.players ?? []).filter((id) => byId.has(id)).slice(0, 5),
    [practice.playCards?.players, byId],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const baseLineup = useMemo(
    () => practiceBaseLineup(selectedIds, byId, team.requirement),
    [selectedIds, byId, team.requirement],
  );

  const attending = useMemo(
    () =>
      practice.attending
        .map((id) => byId.get(id))
        .filter((p): p is Player => !!p)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [practice.attending, byId],
  );

  const teamA = useMemo(
    () => practice.teams.A.filter((id) => practice.attending.includes(id) && byId.has(id)),
    [practice.teams.A, practice.attending, byId],
  );
  const teamB = useMemo(
    () => practice.teams.B.filter((id) => practice.attending.includes(id) && byId.has(id)),
    [practice.teams.B, practice.attending, byId],
  );

  // Escape closes the Players sheet without closing the underlying Play Cards modal.
  useEffect(() => {
    if (!pickingPlayers) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPickingPlayers(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickingPlayers]);

  const playersButton = (
    <button
      type="button"
      className={`play-chip ${selectedIds.length > 0 ? 'on' : ''}`}
      onClick={() => setPickingPlayers(true)}
    >
      {selectedIds.length > 0 ? `Players (${selectedIds.length}/5)` : 'Players'}
    </button>
  );

  return (
    <>
      <PlayCardsModal
        lineup={baseLineup}
        byId={byId}
        positions={team.positions}
        segmentTitle={drillTitle}
        saved={practice.playCards?.cards}
        resolveLineup={(kind, offenseFormation, defenseFormation) =>
          practiceCardLineup(
            selectedIds,
            byId,
            team.positions,
            team.requirement,
            kind,
            offenseFormation,
            defenseFormation,
          )
        }
        toolbarAction={playersButton}
        suspended={pickingPlayers}
        onSave={(updater) => void updatePracticePlayCards(practice.id, updater)}
        onClose={onClose}
      />

      {pickingPlayers && (
        <Sheet title="Players on play cards" className="over-modal" onClose={() => setPickingPlayers(false)}>
          {attending.length === 0 ? (
            <p className="hint">
              Nobody is marked as attending. Cards show generic Guard, Forward, and Center spots.
            </p>
          ) : (
            <>
              {(teamA.length > 0 || teamB.length > 0 || selectedIds.length > 0) && (
                <div className="footer-row">
                  {teamA.length > 0 && (
                    <button
                      type="button"
                      className="btn small secondary"
                      onClick={() => void setPracticePlayCardPlayers(practice.id, teamA.slice(0, 5))}
                    >
                      Team A
                    </button>
                  )}
                  {teamB.length > 0 && (
                    <button
                      type="button"
                      className="btn small secondary"
                      onClick={() => void setPracticePlayCardPlayers(practice.id, teamB.slice(0, 5))}
                    >
                      Team B
                    </button>
                  )}
                  {selectedIds.length > 0 && (
                    <button
                      type="button"
                      className="btn small secondary"
                      onClick={() => void setPracticePlayCardPlayers(practice.id, [])}
                    >
                      Use positions
                    </button>
                  )}
                </div>
              )}
              <p className="hint">
                {selectedIds.length === 0
                  ? 'Pick up to 5 players, or leave empty to show Guard, Forward, and Center.'
                  : selectedIds.length < 5
                    ? `${selectedIds.length} of 5 chosen. Open spots show Guard, Forward, or Center.`
                    : '5 of 5 chosen. Uncheck a player to swap someone else in.'}
              </p>
              <ul className="list">
                {attending.map((p) => {
                  const checked = selectedSet.has(p.id);
                  const disabled = !checked && selectedIds.length >= 5;
                  const label = shortPlayerName(p.name);
                  return (
                    <li key={p.id}>
                      <label className={`list-item check ${disabled ? 'disabled' : ''}`}>
                        <Jersey number={p.number} />
                        <span className="list-title">{label}</span>
                        <PositionChips skills={p.skills} positions={team.positions} />
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => void togglePracticePlayCardPlayer(practice.id, p.id)}
                          aria-label={`${label} on play cards`}
                        />
                        <span className="checkmark" aria-hidden />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
