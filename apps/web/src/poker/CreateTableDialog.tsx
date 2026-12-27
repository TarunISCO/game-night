import type { BettingLimit, PokerRoomSettings } from '@game-night/game-poker';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { limits } from './labels';

export const STAKE_PRESETS = [
  { smallBlind: 10, bigBlind: 20, buyIn: 1_000 },
  { smallBlind: 50, bigBlind: 100, buyIn: 2_000 },
  { smallBlind: 250, bigBlind: 500, buyIn: 10_000 },
] as const;
const DEFAULT_STAKES = STAKE_PRESETS[1];
const shortLimits: Record<BettingLimit, string> = {
  'no-limit': 'NL',
  'pot-limit': 'PL',
  'fixed-limit': 'FL',
};

export interface CreateTableRequest {
  settings: PokerRoomSettings;
  password: string | undefined;
}

interface Props {
  open: boolean;
  busy: boolean;
  defaultName: string;
  onClose: () => void;
  onCreate: (request: CreateTableRequest) => void;
}

export function CreateTableDialog({ open, busy, defaultName, onClose, onCreate }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tournament, setTournament] = useState(false);
  const [stakes, setStakes] = useState({
    smallBlind: String(DEFAULT_STAKES.smallBlind),
    bigBlind: String(DEFAULT_STAKES.bigBlind),
    buyIn: String(DEFAULT_STAKES.buyIn),
  });

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  const matchesPreset = (preset: (typeof STAKE_PRESETS)[number]) =>
    Number(stakes.smallBlind) === preset.smallBlind &&
    Number(stakes.bigBlind) === preset.bigBlind &&
    Number(stakes.buyIn) === preset.buyIn;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const limit = String(fields.get('limit')) as BettingLimit;
    onCreate({
      settings: {
        name: String(fields.get('name')),
        inviteOnly: fields.get('visibility') === 'link',
        limit,
        buyIn: Number(stakes.buyIn),
        rebuys: !tournament && fields.has('rebuys'),
        smallBlind: Number(stakes.smallBlind),
        bigBlind: Number(stakes.bigBlind),
        turnSeconds: Number(fields.get('turnSeconds')),
        blindLevelMinutes: tournament ? Number(fields.get('blindLevelMinutes')) : null,
      },
      password: String(fields.get('password') ?? '') || undefined,
    });
  }

  return (
    <dialog
      ref={dialog}
      className="create-dialog"
      aria-labelledby="create-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <form onSubmit={submit}>
          <h3 id="create-title">Create a table</h3>
          <label>
            Table name
            <input
              name="name"
              autoComplete="off"
              maxLength={48}
              defaultValue={defaultName}
              required
              autoFocus
            />
          </label>
          <fieldset>
            <legend>Format</legend>
            <div className="segmented">
              <label>
                <input
                  type="radio"
                  name="format"
                  checked={!tournament}
                  onChange={() => setTournament(false)}
                />
                <span>Casual cash game</span>
              </label>
              <label>
                <input
                  type="radio"
                  name="format"
                  checked={tournament}
                  onChange={() => setTournament(true)}
                />
                <span>Tournament</span>
              </label>
            </div>
          </fieldset>
          {tournament && (
            <p className="form-hint">
              Seats lock at the first deal, blinds double every level, and there are no rebuys.
            </p>
          )}
          <fieldset>
            <legend>Stakes (blinds · buy-in)</legend>
            <div className="stake-presets">
              {STAKE_PRESETS.map((preset) => (
                <label key={preset.bigBlind}>
                  <input
                    type="radio"
                    name="stakes"
                    checked={matchesPreset(preset)}
                    onChange={() =>
                      setStakes({
                        smallBlind: String(preset.smallBlind),
                        bigBlind: String(preset.bigBlind),
                        buyIn: String(preset.buyIn),
                      })
                    }
                  />
                  <span>
                    {preset.smallBlind}/{preset.bigBlind}
                    <small>{preset.buyIn.toLocaleString()} chips</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-row">
            <fieldset>
              <legend>Betting</legend>
              <div className="segmented">
                {Object.entries(limits).map(([value, title], index) => (
                  <label key={value} title={title}>
                    <input type="radio" name="limit" value={value} defaultChecked={index === 0} />
                    <span>{shortLimits[value as BettingLimit]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Who can join</legend>
              <div className="segmented">
                <label>
                  <input type="radio" name="visibility" value="link" defaultChecked />
                  <span>Link only</span>
                </label>
                <label>
                  <input type="radio" name="visibility" value="public" />
                  <span>Public</span>
                </label>
              </div>
            </fieldset>
          </div>
          <details className="advanced">
            <summary>
              Advanced: custom blinds, turn timer, password{tournament ? '' : ', rebuys'}
            </summary>
            <div className="advanced-grid">
              <label>
                Small blind
                <input
                  type="number"
                  min="1"
                  value={stakes.smallBlind}
                  onChange={(event) => setStakes({ ...stakes, smallBlind: event.target.value })}
                  required
                />
              </label>
              <label>
                Big blind
                <input
                  type="number"
                  min="1"
                  value={stakes.bigBlind}
                  onChange={(event) => setStakes({ ...stakes, bigBlind: event.target.value })}
                  required
                />
              </label>
              <label>
                Buy-in
                <input
                  type="number"
                  min="1"
                  value={stakes.buyIn}
                  onChange={(event) => setStakes({ ...stakes, buyIn: event.target.value })}
                  required
                />
              </label>
              <label>
                Turn seconds
                <input name="turnSeconds" type="number" min="1" defaultValue="20" required />
              </label>
              {tournament && (
                <label>
                  Minutes per level
                  <input
                    name="blindLevelMinutes"
                    type="number"
                    min="1"
                    max="1440"
                    defaultValue="5"
                    required
                  />
                </label>
              )}
              <label className="advanced-wide">
                Table password (optional)
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  maxLength={128}
                />
              </label>
              {!tournament && (
                <label className="check-choice advanced-wide">
                  <input type="checkbox" name="rebuys" /> Allow rebuys at zero chips
                </label>
              )}
            </div>
          </details>
          <div className="dialog-actions">
            <button type="button" className="btn secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="btn" disabled={busy}>
              Create &amp; sit down
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
