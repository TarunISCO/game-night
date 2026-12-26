import type { PokerTournamentView } from '@game-night/game-poker';

type Blinds = { readonly smallBlind: number; readonly bigBlind: number };

export class Tournament {
  private level = 0;
  private activeMs = 0;
  private runningSince: number | null;
  private currentBlinds: Blinds;
  private outcome: PokerTournamentView['result'] = null;

  constructor(
    { smallBlind, bigBlind }: Blinds,
    private readonly intervalMs: number,
    private readonly blindCap: number,
    now: number,
  ) {
    this.runningSince = now;
    this.currentBlinds = { smallBlind, bigBlind };
  }

  get result() {
    return this.outcome;
  }

  setPaused(paused: boolean, now: number) {
    if (this.outcome) return;
    if (paused && this.runningSince !== null) {
      this.activeMs = this.elapsed(now);
      this.runningSince = null;
    } else if (!paused && this.runningSince === null) {
      this.runningSince = now;
    }
  }

  finish(result: NonNullable<PokerTournamentView['result']>, now: number) {
    this.setPaused(true, now);
    this.outcome = result;
  }

  get blinds(): Blinds {
    return this.currentBlinds;
  }

  advanceBetweenHands(now: number) {
    const targetLevel = Math.floor(this.elapsed(now) / this.intervalMs);
    while (this.level < targetLevel && this.blinds.smallBlind < this.blindCap) {
      this.currentBlinds = {
        smallBlind: Math.min(this.blindCap, this.blinds.smallBlind * 2),
        bigBlind: Math.min(this.blindCap, this.blinds.bigBlind * 2),
      };
      this.level++;
    }
    return this.blinds;
  }

  view(now: number): PokerTournamentView {
    return {
      level: this.level + 1,
      nextLevelInMs:
        this.outcome || this.blinds.smallBlind === this.blindCap
          ? null
          : Math.max(0, (this.level + 1) * this.intervalMs - this.elapsed(now)),
      result: this.outcome,
    };
  }

  private elapsed(now: number) {
    return this.activeMs + (this.runningSince === null ? 0 : now - this.runningSince);
  }
}
