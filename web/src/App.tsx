import { useEffect } from 'react';
import { AccountPanel } from './AccountPanel';
import { AskPanel } from './AskPanel';
import { BallFeed } from './BallFeed';
import { ballText } from './ballText';
import { ChatPanel } from './ChatPanel';
import { Leaderboard } from './Leaderboard';
import { PredictionPanel } from './PredictionPanel';
import { Scoreboard } from './Scoreboard';
import { useAccount } from './useAccount';
import { useChat } from './useChat';
import { useMatch } from './useMatch';
import { usePredictions } from './usePredictions';

export function App() {
  const account = useAccount();
  const chat = useChat('demo', account.token);
  // Balls, points and chat all come through one WebSocket, opened here.
  const { match, balls, leaderboard, status, retry } = useMatch('demo', chat.receive);
  const { mine, predict } = usePredictions('demo', account.token, leaderboard);
  // At the start and after every lost connection, load the last messages. Chat
  // has no replay like the balls have.
  const { load } = chat;
  useEffect(() => {
    if (status === 'live') load();
  }, [status, load]);

  const newest = balls[0];
  // Reading every ball aloud would be too much, so a screen reader hears only
  // wickets and the end of an over, innings or game.
  const news = balls.find((ball) => ball.wicket || ball.ended);

  return (
    <main>
      <header>
        <h1>Krikbuzz Live</h1>
        <AccountPanel account={account} />
      </header>

      {match && (
        <p className="match-line">
          {match.title}
          <span className={`status ${status}`} role="status">
            {status === 'live' ? 'Live' : status === 'reconnecting' ? 'Reconnecting...' : ''}
          </span>
        </p>
      )}

      {status === 'notFound' && <p className="card">This match does not exist.</p>}
      {status === 'error' && (
        <div className="card" role="alert">
          <p>Could not load the match. Check your internet and try again.</p>
          <button type="button" className="main" onClick={retry}>Try again</button>
        </div>
      )}
      {!newest && status !== 'notFound' && status !== 'error' && (
        <p className="card" role="status">
          {match ? 'Waiting for the next ball...' : 'Loading the match...'}
        </p>
      )}
      {match && newest && (
        <>
          <Scoreboard match={match} ball={newest} />
          <PredictionPanel
            match={match}
            ball={newest}
            loggedIn={account.user !== null}
            mine={mine}
            predict={predict}
          />
          <Leaderboard rows={leaderboard} userId={account.user?.id} />
          <AskPanel matchId="demo" />
          <ChatPanel messages={chat.messages} user={account.user} send={chat.send} />
          <BallFeed balls={balls} />
        </>
      )}
      <p className="hidden" aria-live="polite">
        {news && `${ballText(news)}. ${news.result ?? ''} ${news.battingTeam} ${news.score.runs} for ${news.score.wickets}`}
      </p>
    </main>
  );
}
