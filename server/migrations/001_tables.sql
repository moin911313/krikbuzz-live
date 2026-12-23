-- People who can log in.
create table users (
  id            bigint generated always as identity primary key,
  email         text not null unique check (email = lower(email)),
  password_hash text not null,  -- never the real password
  name          text not null,
  role          text not null default 'fan' check (role in ('fan', 'admin')),
  created_at    timestamptz not null default now()
);

create table matches (
  id                text primary key,  -- short and readable, for example 'demo'
  title             text not null,
  team_a            text not null,
  team_b            text not null,
  overs_per_innings smallint not null check (overs_per_innings > 0),
  status            text not null default 'upcoming' check (status in ('upcoming', 'live', 'finished')),

  -- The number of the newest ball. It only goes up, also after a restart.
  last_seq          integer not null default 0 check (last_seq >= 0),

  -- The demo match never stops: when a game ends, the next one starts and this
  -- goes up by 1. It lets us tell "over 3 of game 7" from "over 3 of game 8".
  game_no           integer not null default 1 check (game_no > 0),

  created_at        timestamptz not null default now()
);

-- One row for every delivery.
create table balls (
  match_id          text not null references matches (id) on delete cascade,
  seq               integer not null check (seq > 0),
  game_no           integer not null check (game_no > 0),
  innings           smallint not null check (innings in (1, 2)),
  batting_team      text not null,

  -- over_no starts at 1. ball_no is how many LEGAL balls this over has so far,
  -- so a wide or no-ball repeats the number before it.
  over_no           smallint not null check (over_no > 0),
  ball_no           smallint not null check (ball_no between 0 and 6),

  batter            text not null,
  non_striker       text not null,
  bowler            text not null,

  runs_bat          smallint not null default 0 check (runs_bat between 0 and 6),
  extras            smallint not null default 0 check (extras >= 0),
  extra_type        text check (extra_type in ('wide', 'noball', 'bye', 'legbye')),
  wicket_type       text check (wicket_type in ('bowled', 'caught', 'lbw', 'runout', 'stumped')),
  player_out        text,

  -- The score AFTER this ball. A fan needs only the newest ball to show the
  -- right scoreboard, with no adding up.
  total_runs        smallint not null check (total_runs >= 0),
  total_wickets     smallint not null check (total_wickets between 0 and 10),
  total_legal_balls smallint not null check (total_legal_balls >= 0),

  -- Added a moment later, so a ball never waits for AI.
  commentary        text,
  commentary_by     text check (commentary_by in ('ai', 'template')),

  created_at        timestamptz not null default now(),

  -- The same seq can never be saved twice in a match. The index behind this key
  -- also makes "every ball after seq 120, in order" fast.
  primary key (match_id, seq),

  -- Extras need a type, and a wicket needs the name of the player who is out.
  constraint extras_have_a_type check ((extras > 0) = (extra_type is not null)),
  constraint wicket_has_a_player check ((wicket_type is not null) = (player_out is not null))
);

-- For questions about one innings, such as "who is the top scorer?".
create index balls_innings_idx on balls (match_id, game_no, innings);
