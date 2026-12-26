import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccountDialog, type AccountMode } from './AccountDialog';
import { AskPanel } from './AskPanel';
import { BallFeed } from './BallFeed';
import { InningsSummary } from './InningsSummary';
import { ballText } from './ballText';
import { ChatPanel } from './ChatPanel';
import { Leaderboard } from './Leaderboard';
import { PredictionPanel } from './PredictionPanel';
import { Scoreboard } from './Scoreboard';
import { useAccount } from './useAccount';
import { WicketAlerts } from './WicketAlerts';
import { useChat } from './useChat';
import { useMatch } from './useMatch';
import { usePredictions } from './usePredictions';

const views = { balls: 'Balls', predict: 'Predict', chat: 'Chat', ask: 'Ask' };
type View = keyof typeof views;

// The same width as in styles.css. From here on, the balls have their own column.
const wide = matchMedia('(min-width: 900px)');
const onWideChange = (changed: () => void) => {
  wide.addEventListener('change', changed);
  return () => wide.removeEventListener('change', changed);
};

export function App() {
  const account = useAccount();
  const chat = useChat('demo', account.token);
  // Balls, points and chat all come through one WebSocket, opened here.
  const { match, balls, leaderboard, summary, status, retry } = useMatch('demo', chat.receive);
  const { mine, predict } = usePredictions('demo', account.token, leaderboard);
  const [accountMode, setAccountMode] = useState<AccountMode>('closed');
  const [chosen, setChosen] = useState<View>('balls');
  const isWide = useSyncExternalStore(onWideChange, () => wide.matches);
  const view = isWide && chosen === 'balls' ? 'predict' : chosen;

  // At the start and after every lost connection, load the last messages. Chat
  // has no replay like the balls have.
  const { load } = chat;
  useEffect(() => {
    if (status === 'live') load();
  }, [status, load]);

  // On a phone, bring the chosen section up to the score, so its text box is on
  // the screen. For the balls, go back to the newest one.
  useEffect(() => {
    if (chosen === 'balls') window.scrollTo(0, 0);
    else if (!wide.matches) document.querySelector('.panel:not([hidden])')?.scrollIntoView();
  }, [chosen]);

  const newest = balls[0];
  // Reading every ball aloud would be too much, so a screen reader hears only
  // wickets and the end of an over, innings or game.
  const news = balls.find((ball) => ball.wicket || ball.ended);
  const logIn = () => setAccountMode('login');
  const offline = status === 'offline';
  const offlineNote = offline && (
    <p className="offline-note">You are offline. Predict, chat and ask work again when the internet is back.</p>
  );

  return (
    <>
      <header>
        <h1>Krikbuzz Live</h1>
        {account.user ? (
          <div className="row">
            <span className="who">{account.user.name}{account.user.role === 'admin' && ' (admin)'}</span>
            <button type="button" onClick={account.logOut}>Log out</button>
          </div>
        ) : (
          <div className="row">
            <button type="button" onClick={logIn}>Log in</button>
            <button type="button" onClick={() => setAccountMode('signup')}>Sign up</button>
          </div>
        )}
      </header>

      {!(match && newest) && (
        <main className="message">
          {status === 'notFound' ? <p>This match does not exist.</p>
          : status === 'error' ? (
            <div role="alert">
              <p>Could not load the match. Check your internet and try again.</p>
              <button type="button" className="main" onClick={retry}>Try again</button>
            </div>
          ) : <p role="status">{match ? 'Waiting for the next ball...' : 'Loading the match...'}</p>}
        </main>
      )}

      {match && newest && (
        <main className="match">
          <h2 className="hidden">{match.title}</h2>
          <Scoreboard match={match} balls={balls} status={status} />
          {/* Before the sections in the page, so the keyboard reaches it first.
              On a phone it is drawn at the bottom, near the thumb. */}
          <nav aria-label="Match sections">
            {(Object.keys(views) as View[]).filter((one) => !isWide || one !== 'balls').map((one) => (
              <button key={one} type="button" aria-current={view === one} onClick={() => setChosen(one)}>{views[one]}</button>
            ))}
          </nav>
          {/* Hidden, not removed: a half written message or question stays. */}
          <section className="balls" aria-labelledby="feed-title" hidden={!isWide && view !== 'balls'}>
            {summary && <InningsSummary summary={summary} openAtStart={isWide} />}
            <WicketAlerts matchId="demo" gameNo={newest.gameNo} gameOver={newest.ended === 'game'} />
            <h2 id="feed-title">Ball by ball</h2>
            <BallFeed balls={balls} />
          </section>
          <div className="panel" hidden={view !== 'predict'}>
            {offlineNote}
            <PredictionPanel
              match={match}
              ball={newest}
              loggedIn={account.user !== null}
              onLogIn={logIn}
              mine={mine}
              predict={predict}
            />
            <Leaderboard rows={leaderboard} userId={account.user?.id} />
          </div>
          <div className="panel" hidden={view !== 'chat'}>
            {offlineNote}
            <ChatPanel messages={chat.messages} user={account.user} offline={offline} onLogIn={logIn} send={chat.send} />
          </div>
          <div className="panel" hidden={view !== 'ask'}>
            {offlineNote}
            <AskPanel matchId="demo" />
          </div>
        </main>
      )}

      <AccountDialog account={account} mode={accountMode} setMode={setAccountMode} />
      <p className="hidden" aria-live="polite">
        {news && `${ballText(news)}. ${news.result ?? ''} ${news.battingTeam} ${news.score.runs} for ${news.score.wickets}`}
      </p>
    </>
  );
}
