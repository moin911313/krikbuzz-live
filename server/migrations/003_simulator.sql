-- What the simulator needs to bowl the next ball: who is batting, who is
-- bowling, the target. It lives in the database, so a restart loses nothing.
alter table matches
  add column sim_state    jsonb,
  add column last_ball_at timestamptz;

alter table balls
  -- Runs needed to win. Empty in the first innings.
  add column target smallint check (target > 0),
  -- What this ball finished, if anything.
  add column ended  text check (ended in ('over', 'innings', 'game')),
  -- Only on the last ball of a game, for example "India won by 5 wickets".
  add column result text check ((result is not null) = (ended is not distinct from 'game'));
