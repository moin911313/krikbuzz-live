-- A short report when an innings ends. First one from our own code, then a
-- better one from AI if it passes our check.
create table innings_summaries (
  match_id     text not null references matches (id) on delete cascade,
  game_no      integer not null,
  innings      smallint not null check (innings in (1, 2)),
  batting_team text not null,
  score        text not null,  -- for example "164/7"
  text         text not null,
  highlights   text[] not null check (cardinality(highlights) = 3),
  written_by   text not null check (written_by in ('ai', 'template')),
  created_at   timestamptz not null default now(),
  primary key (match_id, game_no, innings)
);
