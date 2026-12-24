import type { Delivery } from './cricket.js';

// The commentary every ball starts with. It is made by our own code, so it is
// ready at once and always right. AI replaces it a few seconds later. If the AI
// is down or over its limit, this line stays.
type Facts = Pick<Delivery, 'bowler' | 'batter' | 'runsBat' | 'extraType' | 'wicketType' | 'playerOut'>;

export function simpleLine({ bowler, batter, runsBat, extraType, wicketType, playerOut }: Facts): string {
  switch (wicketType) {
    case 'bowled': return `${bowler} bowls ${playerOut}. OUT!`;
    case 'caught': return `${playerOut} is caught off ${bowler}. OUT!`;
    case 'lbw': return `${playerOut} is out lbw to ${bowler}.`;
    case 'stumped': return `${playerOut} is stumped off ${bowler}. OUT!`;
    case 'runout': return `${playerOut} is run out. OUT!`;
  }
  const runs = runsBat === 1 ? '1 run' : `${runsBat} runs`;
  switch (extraType) {
    case 'wide': return `${bowler} bowls a wide to ${batter}.`;
    case 'noball':
      return `${bowler} bowls a no-ball to ${batter}${runsBat > 0 ? `, who also takes ${runs}` : ''}.`;
    case 'bye': return `${bowler} to ${batter}, and they take a bye.`;
    case 'legbye': return `${bowler} to ${batter}, and they take a leg bye.`;
  }
  if (runsBat === 0) return `${bowler} to ${batter}, no run.`;
  if (runsBat === 4) return `${batter} hits ${bowler} for FOUR!`;
  if (runsBat === 6) return `${batter} hits ${bowler} for SIX!`;
  return `${bowler} to ${batter}, ${runs}.`;
}
