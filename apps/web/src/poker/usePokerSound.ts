import type { PokerRoomView } from '@game-night/game-poker';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalToggle } from './useLocalToggle';

const tones = {
  deal: { wave: 'triangle', notes: [420, 320], beat: 0.045 },
  chips: { wave: 'triangle', notes: [280, 470], beat: 0.035 },
  board: { wave: 'sine', notes: [520, 650], beat: 0.055 },
  payout: { wave: 'sine', notes: [523, 659, 784], beat: 0.075 },
  turn: { wave: 'sine', notes: [700, 880], beat: 0.08 },
} satisfies Record<string, { wave: OscillatorType; notes: number[]; beat: number }>;

type Cue = keyof typeof tones;

function yourTurn(view: PokerRoomView) {
  return view.turnDeadline !== null && !!view.hand?.legalActions.length;
}

function newCues(previous: PokerRoomView, view: PokerRoomView): Cue[] {
  const cues: Cue[] = [];
  const newHand = previous.handNumber !== view.handNumber;
  if (newHand && view.animation?.dealMs) cues.push('deal');
  if (view.chipMotion && view.chipMotion.id !== previous.chipMotion?.id) cues.push('chips');
  if (
    view.animation?.boardMs &&
    (newHand || previous.hand?.board.length !== view.hand?.board.length)
  ) {
    cues.push('board');
  }
  if (view.resultsElapsedMs !== null && (newHand || previous.resultsElapsedMs === null)) {
    cues.push('payout');
  }
  if (yourTurn(view) && (newHand || view.turn !== previous.turn || !yourTurn(previous))) {
    cues.push('turn');
  }
  return cues;
}

function playTones(audio: AudioContext, cues: readonly Cue[]) {
  let start = audio.currentTime;
  for (const cue of cues) {
    const { wave, notes, beat } = tones[cue];
    for (const frequency of notes) {
      const oscillator = audio.createOscillator();
      const envelope = audio.createGain();
      oscillator.type = wave;
      oscillator.frequency.value = frequency;
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(0.035, start + 0.006);
      envelope.gain.linearRampToValueAtTime(0, start + beat);
      oscillator.connect(envelope).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + beat);
      start += beat;
    }
    start += 0.02;
  }
}

const unavailable = 'Sound unavailable. Turn Sound cues off and on to try again.';

export function usePokerSound() {
  const { enabled, unsaved, change } = useLocalToggle('game-night:sound-cues');
  const [issue, setIssue] = useState<string | null>(null);
  const audio = useRef<AudioContext | null>(null);

  const stop = useCallback(() => {
    const context = audio.current;
    audio.current = null;
    if (context && context.state !== 'closed') {
      void context.close().catch((failure: unknown) => {
        console.error('Could not close poker audio', failure);
      });
    }
  }, []);
  useEffect(() => stop, [stop]);

  function reportFailure(failure: unknown) {
    console.warn('Could not start poker audio', failure);
    setIssue(unavailable);
  }

  function start() {
    if (typeof AudioContext !== 'function') {
      setIssue('This browser does not support table sounds.');
      return;
    }
    let context: AudioContext;
    try {
      context = audio.current ?? new AudioContext();
    } catch (failure) {
      reportFailure(failure);
      return;
    }
    audio.current = context;
    setIssue(null);
    void context.resume().catch((failure: unknown) => {
      if (audio.current === context) reportFailure(failure);
    });
  }

  function changeSound(enabled: boolean) {
    change(enabled);
    if (enabled) start();
    else {
      stop();
      setIssue(null);
    }
  }

  function play(previous: PokerRoomView, view: PokerRoomView) {
    const context = audio.current;
    if (!context) return;
    const cues = newCues(previous, view);
    if (!cues.length) return;
    if (context.state !== 'running') {
      setIssue(unavailable);
      return;
    }
    try {
      playTones(context, cues);
    } catch (failure) {
      if (!(failure instanceof DOMException)) throw failure;
      console.warn('Could not play poker audio', failure);
      setIssue(unavailable);
      return;
    }
    setIssue(null);
  }

  return { start, stop, play, settings: { enabled, unsaved, issue, change: changeSound } };
}

export type PokerSoundSettings = ReturnType<typeof usePokerSound>['settings'];
