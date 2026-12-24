-- One guess: "over 12 will give 6-10 runs".
create table predictions (
  match_id   text not null references matches (id) on delete cascade,
  game_no    integer not null,
  innings    smallint not null check (innings in (1, 2)),
  over_no    smallint not null check (over_no > 0),
  user_id    bigint not null references users (id) on delete cascade,
  bucket     text not null check (bucket in ('0-5', '6-10', '11+')),
  -- Both stay empty until the over is finished.
  over_runs  smallint,
  points     smallint check (points in (0, 3, 10)),
  created_at timestamptz not null default now(),

  -- The database itself refuses a second guess by the same fan for one over.
  primary key (match_id, game_no, innings, over_no, user_id)
);

-- For "my predictions" and for deleting a user.
create index predictions_user_idx on predictions (user_id, match_id, created_at desc);
