export interface GameEngine<Setup, State, Action, LegalAction, View> {
  setup(input: Setup): State;
  legalActions(state: State, seat: number): readonly LegalAction[];
  applyAction(state: State, seat: number, action: Action): State;
  view(state: State, seat?: number): View;
  isTerminal(state: State): boolean;
}
